from decimal import Decimal

from django.db import transaction
from rest_framework import serializers

from .models import CatalogItem, CustomerAddress, Coupon, Order, OrderItem, OrderStatusHistory, Review
from apps.food.models import MenuItem, MenuItemAddon, MenuItemVariant


class CatalogItemSerializer(serializers.ModelSerializer):
    provider_name = serializers.SerializerMethodField()

    class Meta:
        model = CatalogItem
        fields = ["id", "provider", "provider_name", "name", "description", "item_type", "category", "price", "is_available"]
        read_only_fields = ["provider", "provider_name"]

    def get_provider_name(self, obj):
        return obj.provider.business_name if obj.provider else ""


class CustomerAddressSerializer(serializers.ModelSerializer):
    class Meta:
        model = CustomerAddress
        fields = ["id", "label", "address_line", "area", "city", "state", "postal_code", "latitude", "longitude", "is_default", "created_at"]
        read_only_fields = ["id", "created_at"]


class OrderStatusHistorySerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderStatusHistory
        fields = ["status", "created_at"]


class ReviewSerializer(serializers.ModelSerializer):
    class Meta:
        model = Review
        fields = ["id", "order", "rating", "comment", "is_published", "created_at"]
        read_only_fields = ["id", "order", "is_published", "created_at"]


class OrderItemSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrderItem
        fields = ["id", "product", "menu_item", "item_name", "quantity", "unit_price", "subtotal", "variant_snapshot", "addons_snapshot"]
        read_only_fields = ["id", "item_name", "unit_price", "subtotal", "variant_snapshot", "addons_snapshot"]


class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True, read_only=True)
    status_history = OrderStatusHistorySerializer(many=True, read_only=True)
    provider_name = serializers.CharField(source="provider.business_name", read_only=True)
    customer_name = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = [
            "id", "order_number", "customer", "customer_name", "provider", "provider_name", "order_type",
            "status", "total_amount", "delivery_address", "contact_phone", "payment_method",
            "payment_status", "items", "status_history", "created_at", "updated_at",
            "booking_details",
        ]
        read_only_fields = ["id", "order_number", "customer", "provider_name", "status", "total_amount", "payment_status", "items", "created_at", "updated_at"]

    def get_customer_name(self, obj):
        return obj.customer.get_full_name() or obj.customer.email


class AdminOrderSerializer(OrderSerializer):
    customer_email = serializers.EmailField(source="customer.email", read_only=True)

    class Meta(OrderSerializer.Meta):
        fields = OrderSerializer.Meta.fields + ["customer_email"]


class CreateOrderItemSerializer(serializers.Serializer):
    product = serializers.PrimaryKeyRelatedField(
        queryset=CatalogItem.objects.filter(
            is_available=True,
            provider__verification_status="approved",
            provider__user__is_active=True,
        ),
        required=False,
        allow_null=True,
    )
    menu_item = serializers.PrimaryKeyRelatedField(
        queryset=MenuItem.objects.filter(
            is_available=True,
            category__restaurant__is_active=True,
            category__restaurant__is_open=True,
            category__restaurant__provider__verification_status="approved",
            category__restaurant__provider__user__is_active=True,
        ),
        required=False,
        allow_null=True,
    )
    variant_id = serializers.PrimaryKeyRelatedField(queryset=MenuItemVariant.objects.all(), required=False, allow_null=True, source="variant")
    addon_ids = serializers.PrimaryKeyRelatedField(queryset=MenuItemAddon.objects.all(), required=False, many=True, source="addons")
    item_name = serializers.CharField(max_length=255, required=False)
    quantity = serializers.IntegerField(min_value=1)
    unit_price = serializers.DecimalField(max_digits=10, decimal_places=2, required=False, min_value=Decimal("0"))

    def validate(self, attrs):
        if bool(attrs.get("product")) == bool(attrs.get("menu_item")):
            raise serializers.ValidationError(
                "Choose exactly one catalog product or food menu item."
            )
        return attrs


class RazorpayPaymentVerificationSerializer(serializers.Serializer):
    razorpay_order_id = serializers.RegexField(
        regex=r"^[A-Za-z0-9_]{1,100}$",
    )
    razorpay_payment_id = serializers.RegexField(
        regex=r"^[A-Za-z0-9_]{1,100}$",
    )
    razorpay_signature = serializers.RegexField(
        regex=r"^[A-Fa-f0-9]{64}$",
    )


class CreateOrderSerializer(serializers.Serializer):
    order_type = serializers.ChoiceField(choices=Order.OrderType.choices)
    provider = serializers.PrimaryKeyRelatedField(queryset=Order._meta.get_field("provider").remote_field.model.objects.all(), required=False, allow_null=True)
    delivery_address = serializers.CharField(required=False, allow_blank=True)
    contact_phone = serializers.CharField(max_length=20)
    payment_method = serializers.ChoiceField(choices=Order.PaymentMethod.choices)
    booking_details = serializers.JSONField(required=False, default=dict)
    items = CreateOrderItemSerializer(many=True, allow_empty=False)

    def validate_booking_details(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError(
                "Booking details must be an object."
            )
        if len(str(value)) > 4000:
            raise serializers.ValidationError(
                "Booking details are too large."
            )
        return value

    def to_representation(self, instance):
        return OrderSerializer(instance, context=self.context).data

    @transaction.atomic
    def create(self, validated_data):
        item_data = validated_data.pop("items")
        customer = self.context["request"].user
        total = Decimal("0")
        prepared_items = []
        provider = validated_data.get("provider")

        for item in item_data:
            product = item.get("product")
            menu_item = item.get("menu_item")
            if menu_item:
                if validated_data["order_type"] != Order.OrderType.FOOD:
                    raise serializers.ValidationError(
                        {"items": "Menu items can only be ordered as food."}
                    )
                if not menu_item.is_available or not menu_item.category.restaurant.is_active or not menu_item.category.restaurant.is_open:
                    raise serializers.ValidationError({"items": f"{menu_item.name} is not available."})
                variant = item.get("variant")
                addons = item.get("addons", [])
                if len({addon.id for addon in addons}) != len(addons):
                    raise serializers.ValidationError(
                        {"items": "An add-on cannot be selected more than once."}
                    )
                if variant and (
                    variant.menu_item_id != menu_item.id
                    or not variant.is_available
                ):
                    raise serializers.ValidationError({"items": "The selected variant does not belong to the menu item."})
                if any(
                    addon.menu_item_id != menu_item.id
                    or not addon.is_available
                    for addon in addons
                ):
                    raise serializers.ValidationError({"items": "One or more add-ons do not belong to the menu item."})
                item_name = menu_item.name
                unit_price = menu_item.price + (variant.price_delta if variant else Decimal("0")) + sum((addon.price for addon in addons), Decimal("0"))
                item_provider = menu_item.category.restaurant.provider
                if provider and provider.id != item_provider.id:
                    raise serializers.ValidationError(
                        {"items": "All items must belong to the selected provider."}
                    )
                provider = provider or item_provider
                prepared_items.append((None, menu_item, item_name, item["quantity"], unit_price, unit_price * item["quantity"], variant, addons))
                total += unit_price * item["quantity"]
                continue
            if product:
                if not product.is_available:
                    raise serializers.ValidationError({"items": f"{product.name} is not available."})
                expected_item_type = {
                    Order.OrderType.SHOPPING: CatalogItem.ItemType.PRODUCT,
                    Order.OrderType.SERVICE: CatalogItem.ItemType.SERVICE,
                    Order.OrderType.BOOKING: CatalogItem.ItemType.BOOKING,
                }.get(validated_data["order_type"])
                if product.item_type != expected_item_type:
                    raise serializers.ValidationError(
                        {"items": "The selected item does not match this order type."}
                    )
                if provider and product.provider_id != provider.id:
                    raise serializers.ValidationError({"items": "All items must belong to the selected provider."})
                if product.provider_id is None:
                    raise serializers.ValidationError(
                        {"items": f"{product.name} has no provider available to fulfil this order."}
                    )
                item_name = product.name
                unit_price = product.price
                item_provider = product.provider
                if provider and provider.id != item_provider.id:
                    raise serializers.ValidationError(
                        {"items": "All items must belong to the selected provider."}
                    )
                provider = provider or item_provider
            else:
                raise serializers.ValidationError(
                    {"items": "Select an available catalog item for each order line."}
                )
            subtotal = unit_price * item["quantity"]
            total += subtotal
            prepared_items.append((product, None, item_name, item["quantity"], unit_price, subtotal, None, []))

        order = Order.objects.create(
            customer=customer,
            provider=provider,
            total_amount=total,
            **validated_data,
        )
        for product, menu_item, item_name, quantity, unit_price, subtotal, variant, addons in prepared_items:
            OrderItem.objects.create(order=order, product=product, menu_item=menu_item, item_name=item_name, quantity=quantity, unit_price=unit_price, subtotal=subtotal, variant_snapshot={"id": variant.id, "name": variant.name, "price_delta": str(variant.price_delta)} if variant else {}, addons_snapshot=[{"id": addon.id, "name": addon.name, "price": str(addon.price)} for addon in addons])
        return order
