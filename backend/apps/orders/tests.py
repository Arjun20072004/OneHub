import hashlib
import hmac
import json
from decimal import Decimal
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.urls import reverse
from rest_framework.test import APIClient

from apps.notifications.models import Notification
from apps.users.models import ProviderProfile, Role, UserRole
from apps.food.models import MenuCategory, MenuItem, MenuItemAddon, MenuItemVariant, Restaurant

from .models import CatalogItem, Order


@override_settings(
    RAZORPAY_KEY_ID="rzp_test_id",
    RAZORPAY_KEY_SECRET="test_secret",
    RAZORPAY_WEBHOOK_SECRET="webhook_secret",
)
class RazorpayPaymentTests(TestCase):
    def setUp(self):
        user_model = get_user_model()
        self.customer = user_model.objects.create_user(
            username="customer@example.com",
            email="customer@example.com",
            password="StrongPassword456!",
        )
        customer_role, _ = Role.objects.get_or_create(
            name=Role.RoleType.CUSTOMER,
        )
        UserRole.objects.create(user=self.customer, role=customer_role)
        self.client = APIClient()
        self.client.force_authenticate(self.customer)
        self.order = Order.objects.create(
            customer=self.customer,
            order_type=Order.OrderType.SHOPPING,
            total_amount=Decimal("125.50"),
            payment_method=Order.PaymentMethod.ONLINE,
        )

    @patch("apps.orders.views.create_razorpay_order")
    def test_initializes_gateway_order_using_server_amount(self, create_gateway_order):
        create_gateway_order.return_value = "order_123"

        response = self.client.post(
            reverse("payment-initialize", kwargs={"order_id": self.order.id}),
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["amount"], 12550)
        self.assertEqual(response.data["gateway_order_id"], "order_123")
        create_gateway_order.assert_called_once_with(
            order_number=self.order.order_number,
            amount_paise=12550,
        )
        self.order.refresh_from_db()
        self.assertEqual(self.order.gateway_order_id, "order_123")

    @patch("apps.orders.views.capture_razorpay_payment")
    @patch("apps.orders.views.verify_razorpay_signature", return_value=True)
    def test_payment_is_recorded_only_after_server_capture(
        self,
        _verify_signature,
        capture_payment,
    ):
        self.order.gateway_order_id = "order_123"
        self.order.save(update_fields=["gateway_order_id"])
        response = self.client.post(
            reverse("payment-verify", kwargs={"order_id": self.order.id}),
            {
                "razorpay_order_id": "order_123",
                "razorpay_payment_id": "pay_456",
                "razorpay_signature": "a" * 64,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        capture_payment.assert_called_once_with(
            payment_id="pay_456",
            gateway_order_id="order_123",
            amount_paise=12550,
        )
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, Order.PaymentStatus.PAID)
        self.assertEqual(self.order.gateway_payment_id, "pay_456")

    @patch("apps.orders.views.capture_razorpay_payment")
    def test_rejects_payment_for_another_gateway_order(self, capture_payment):
        self.order.gateway_order_id = "order_real"
        self.order.save(update_fields=["gateway_order_id"])
        response = self.client.post(
            reverse("payment-verify", kwargs={"order_id": self.order.id}),
            {
                "razorpay_order_id": "order_other",
                "razorpay_payment_id": "pay_456",
                "razorpay_signature": "a" * 64,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        capture_payment.assert_not_called()
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, Order.PaymentStatus.PENDING)

    def test_signed_payment_captured_webhook_records_payment(self):
        self.order.gateway_order_id = "order_123"
        self.order.save(update_fields=["gateway_order_id"])
        body = json.dumps(
            {
                "event": "payment.captured",
                "payload": {
                    "payment": {
                        "entity": {
                            "id": "pay_456",
                            "order_id": "order_123",
                            "amount": 12550,
                            "currency": "INR",
                            "status": "captured",
                        }
                    }
                },
            }
        ).encode()
        signature = hmac.new(
            b"webhook_secret",
            body,
            hashlib.sha256,
        ).hexdigest()

        response = self.client.post(
            reverse("razorpay-webhook"),
            data=body,
            content_type="application/json",
            HTTP_X_RAZORPAY_SIGNATURE=signature,
        )

        self.assertEqual(response.status_code, 200)
        self.order.refresh_from_db()
        self.assertEqual(self.order.payment_status, Order.PaymentStatus.PAID)
        self.assertEqual(self.order.gateway_payment_id, "pay_456")

    @patch("apps.orders.views.capture_razorpay_payment")
    @patch("apps.orders.views.verify_razorpay_signature", return_value=True)
    def test_online_order_reaches_provider_only_after_payment(
        self,
        _verify_signature,
        _capture_payment,
    ):
        provider_user = get_user_model().objects.create_user(
            username="paid-provider@example.com",
            email="paid-provider@example.com",
            password="StrongPassword456!",
        )
        provider = ProviderProfile.objects.create(
            user=provider_user,
            business_name="Paid Order Provider",
            business_address="Somewhere",
            city="Hyderabad",
            verification_status=ProviderProfile.VerificationStatus.APPROVED,
        )
        self.order.provider = provider
        self.order.gateway_order_id = "order_123"
        self.order.save(update_fields=["provider", "gateway_order_id"])

        provider_client = APIClient()
        provider_client.force_authenticate(provider_user)
        provider_orders_url = reverse("provider-order-list")
        self.assertEqual(provider_client.get(provider_orders_url).data, [])

        response = self.client.post(
            reverse("payment-verify", kwargs={"order_id": self.order.id}),
            {
                "razorpay_order_id": "order_123",
                "razorpay_payment_id": "pay_456",
                "razorpay_signature": "a" * 64,
            },
            format="json",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(len(provider_client.get(provider_orders_url).data), 1)
        self.assertTrue(
            Notification.objects.filter(
                recipient=provider_user,
                title="New order received",
            ).exists()
        )

    def test_order_uses_catalog_price_instead_of_client_price(self):
        provider_user = get_user_model().objects.create_user(
            username="catalog-provider@example.com",
            email="catalog-provider@example.com",
            password="StrongPassword456!",
        )
        provider = ProviderProfile.objects.create(
            user=provider_user,
            business_name="Local Shop",
            business_address="Somewhere",
            city="Hyderabad",
            verification_status=ProviderProfile.VerificationStatus.APPROVED,
        )
        product = CatalogItem.objects.create(
            provider=provider,
            name="Local product",
            item_type=CatalogItem.ItemType.PRODUCT,
            category="electronics",
            price=Decimal("49.99"),
            is_available=True,
        )

        response = self.client.post(
            reverse("order-list-create"),
            {
                "order_type": "shopping",
                "payment_method": "cash",
                "contact_phone": "5551234567",
                "items": [
                    {
                        "product": product.id,
                        "quantity": 2,
                        "unit_price": "0.01",
                    }
                ],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["total_amount"], "99.98")
        self.assertEqual(response.data["provider"], provider.id)

    def test_unassigned_catalog_items_cannot_be_submitted_as_orders(self):
        order_count = Order.objects.filter(customer=self.customer).count()
        product = CatalogItem.objects.create(
            name="Unassigned product",
            item_type=CatalogItem.ItemType.PRODUCT,
            category="electronics",
            price=Decimal("49.99"),
            is_available=True,
        )

        response = self.client.post(
            reverse("order-list-create"),
            {
                "order_type": "shopping",
                "payment_method": "cash",
                "contact_phone": "5551234567",
                "items": [{"product": product.id, "quantity": 1}],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(
            Order.objects.filter(customer=self.customer).count(),
            order_count,
        )

    def test_food_order_routes_to_restaurant_and_preserves_customizations(self):
        provider_user = get_user_model().objects.create_user(
            username="restaurant@example.com",
            email="restaurant@example.com",
            password="StrongPassword456!",
        )
        provider = ProviderProfile.objects.create(
            user=provider_user,
            business_name="Shawarma House",
            business_address="Somewhere",
            city="Hyderabad",
            verification_status=ProviderProfile.VerificationStatus.APPROVED,
        )
        restaurant = Restaurant.objects.create(
            provider=provider,
            name="Shawarma House",
            cuisine="Middle Eastern",
            address="Main Road",
            city="Hyderabad",
        )
        category = MenuCategory.objects.create(
            restaurant=restaurant,
            name="Shawarma",
        )
        menu_item = MenuItem.objects.create(
            category=category,
            name="Chicken shawarma",
            price=Decimal("180.00"),
        )
        variant = MenuItemVariant.objects.create(
            menu_item=menu_item,
            name="Large",
            price_delta=Decimal("30.00"),
        )
        addon = MenuItemAddon.objects.create(
            menu_item=menu_item,
            name="Extra garlic sauce",
            price=Decimal("20.00"),
        )

        response = self.client.post(
            reverse("order-list-create"),
            {
                "order_type": "food",
                "delivery_address": "12 Main Road, Hyderabad",
                "contact_phone": "5551234567",
                "payment_method": "cash",
                "items": [{
                    "menu_item": menu_item.id,
                    "variant_id": variant.id,
                    "addon_ids": [addon.id],
                    "quantity": 2,
                }],
            },
            format="json",
        )

        self.assertEqual(response.status_code, 201, response.data)
        self.assertEqual(response.data["provider"], provider.id)
        self.assertEqual(response.data["total_amount"], "460.00")
        self.assertEqual(response.data["items"][0]["variant_snapshot"]["name"], "Large")
        self.assertEqual(
            response.data["items"][0]["addons_snapshot"][0]["name"],
            "Extra garlic sauce",
        )

        self.client.force_authenticate(provider_user)
        provider_response = self.client.get(reverse("provider-order-list"))
        self.assertEqual(provider_response.status_code, 200)
        self.assertEqual(
            provider_response.data[0]["items"][0]["addons_snapshot"][0]["name"],
            "Extra garlic sauce",
        )

    def test_provider_can_only_manage_owned_catalog_items(self):
        provider_user = get_user_model().objects.create_user(
            username="provider@example.com",
            email="provider@example.com",
            password="StrongPassword456!",
        )
        provider = ProviderProfile.objects.create(
            user=provider_user,
            business_name="Provider One",
            business_address="Somewhere",
            city="Hyderabad",
            verification_status=ProviderProfile.VerificationStatus.APPROVED,
        )
        owned_item = CatalogItem.objects.create(
            provider=provider,
            name="Service",
            item_type=CatalogItem.ItemType.SERVICE,
            category="repair",
            price=Decimal("100"),
        )
        self.client.force_authenticate(provider_user)

        response = self.client.get(reverse("provider-catalog-list-create"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual([item["id"] for item in response.data], [owned_item.id])

        create_response = self.client.post(
            reverse("provider-catalog-list-create"),
            {
                "name": "New service",
                "item_type": "service",
                "category": "repair",
                "price": "125.00",
                "is_available": True,
            },
            format="json",
        )
        self.assertEqual(create_response.status_code, 201)
        self.assertEqual(create_response.data["provider"], provider.id)

    def test_catalog_hides_unapproved_providers(self):
        provider_user = get_user_model().objects.create_user(
            username="pending@example.com",
            email="pending@example.com",
            password="StrongPassword456!",
        )
        provider = ProviderProfile.objects.create(
            user=provider_user,
            business_name="Pending Provider",
            business_address="Somewhere",
            city="Hyderabad",
            verification_status=ProviderProfile.VerificationStatus.PENDING,
        )
        CatalogItem.objects.create(
            provider=provider,
            name="Unapproved listing",
            item_type=CatalogItem.ItemType.SERVICE,
            category="repair",
            price=Decimal("100"),
        )

        response = self.client.get(reverse("catalog-list"))

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data, [])

    def test_catalog_search_ranks_matching_product_names_first(self):
        provider_user = get_user_model().objects.create_user(
            username="search-provider@example.com",
            email="search-provider@example.com",
            password="StrongPassword456!",
        )
        provider = ProviderProfile.objects.create(
            user=provider_user,
            business_name="Phone Shop",
            business_address="Somewhere",
            city="Hyderabad",
            verification_status=ProviderProfile.VerificationStatus.APPROVED,
        )
        iphone = CatalogItem.objects.create(
            provider=provider,
            name="Apple iPhone 15 Pro",
            item_type=CatalogItem.ItemType.PRODUCT,
            category="Mobile phones",
            price=Decimal("99999.00"),
        )
        CatalogItem.objects.create(
            provider=provider,
            name="Protective phone case",
            description="Compatible with iPhone devices",
            item_type=CatalogItem.ItemType.PRODUCT,
            category="Accessories",
            price=Decimal("799.00"),
        )

        response = self.client.get(
            reverse("catalog-list"),
            {"type": "product", "search": "I need an iPhone"},
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data[0]["id"], iphone.id)
