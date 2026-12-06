import json

from django.db import transaction
from django.conf import settings
from django.db.models import Q
from django.shortcuts import get_object_or_404

from rest_framework import generics, permissions, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.authentication.permissions import IsAdmin
from apps.notifications.services import (
    create_notification,
    notify_admins,
)
from apps.providers.permissions import IsApprovedProvider
from apps.search import build_search
from apps.users.models import ProviderProfile

from .models import (
    CatalogItem,
    CustomerAddress,
    Order,
    OrderStatusHistory,
    Review,
)
from .payments import (
    PaymentGatewayError,
    capture_razorpay_payment,
    create_razorpay_order,
    is_razorpay_configured,
    is_razorpay_webhook_configured,
    verify_razorpay_signature,
    verify_razorpay_webhook_signature,
)
from .permissions import HasCustomerRole
from .serializers import (
    AdminOrderSerializer,
    CatalogItemSerializer,
    CustomerAddressSerializer,
    CreateOrderSerializer,
    OrderSerializer,
    RazorpayPaymentVerificationSerializer,
    ReviewSerializer,
)


def notify_order_received(order):
    if order.provider:
        create_notification(
            recipient=order.provider.user,
            notification_type="order",
            title="New order received",
            message=(
                f"Order {order.order_number} has been placed "
                f"for ₹{order.total_amount}."
            ),
            action_url="/provider/orders",
        )

    notify_admins(
        notification_type="order",
        title="New order received",
        message=(
            f"Order {order.order_number} for "
            f"₹{order.total_amount} requires attention."
        ),
        action_url="/admin/orders",
    )


class CustomerAddressListCreateView(generics.ListCreateAPIView):
    serializer_class = CustomerAddressSerializer
    permission_classes = [HasCustomerRole]

    def get_queryset(self):
        return CustomerAddress.objects.filter(
            customer=self.request.user
        ).order_by(
            "-is_default",
            "-created_at",
        )

    def perform_create(self, serializer):
        if serializer.validated_data.get("is_default"):
            CustomerAddress.objects.filter(
                customer=self.request.user
            ).update(
                is_default=False
            )

        serializer.save(
            customer=self.request.user
        )


class CustomerAddressDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = CustomerAddressSerializer
    permission_classes = [HasCustomerRole]

    def get_queryset(self):
        return CustomerAddress.objects.filter(
            customer=self.request.user
        )

    def perform_update(self, serializer):
        if serializer.validated_data.get("is_default"):
            CustomerAddress.objects.filter(
                customer=self.request.user
            ).update(
                is_default=False
            )

        serializer.save()


class CatalogListView(generics.ListAPIView):
    serializer_class = CatalogItemSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        queryset = (
            CatalogItem.objects
            .filter(is_available=True)
            .filter(
                provider__verification_status=(
                    ProviderProfile.VerificationStatus.APPROVED
                ),
                provider__user__is_active=True,
            )
            .select_related("provider")
        )

        item_type = self.request.query_params.get("type")
        search = self.request.query_params.get("search")

        if item_type:
            queryset = queryset.filter(
                item_type=item_type
            )

        if search:
            terms, matching, ranking = build_search(
                search,
                (
                    ("name", 8),
                    ("category", 4),
                    ("description", 1),
                ),
            )
            if terms:
                queryset = queryset.filter(matching).annotate(
                    _search_rank=ranking
                ).order_by("-_search_rank", "name")
            else:
                queryset = queryset.none()

        category = self.request.query_params.get("category")
        if category:
            queryset = queryset.filter(category__iexact=category)

        if not search:
            queryset = queryset.order_by("name")
        return queryset


class CatalogDetailView(generics.RetrieveAPIView):
    serializer_class = CatalogItemSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        return (
            CatalogItem.objects
            .filter(is_available=True)
            .filter(
                provider__verification_status=(
                    ProviderProfile.VerificationStatus.APPROVED
                ),
                provider__user__is_active=True,
            )
            .select_related("provider")
        )


class ProviderCatalogItemListCreateView(generics.ListCreateAPIView):
    serializer_class = CatalogItemSerializer
    permission_classes = [IsApprovedProvider]

    def get_queryset(self):
        return CatalogItem.objects.filter(
            provider=self.request.user.provider_profile
        ).order_by("item_type", "name")

    def perform_create(self, serializer):
        serializer.save(provider=self.request.user.provider_profile)


class ProviderCatalogItemDetailView(generics.RetrieveUpdateDestroyAPIView):
    serializer_class = CatalogItemSerializer
    permission_classes = [IsApprovedProvider]

    def get_queryset(self):
        return CatalogItem.objects.filter(
            provider=self.request.user.provider_profile
        )


class CustomerOrderListCreateView(generics.ListCreateAPIView):
    permission_classes = [HasCustomerRole]

    def get_serializer_class(self):
        if self.request.method == "POST":
            return CreateOrderSerializer

        return OrderSerializer

    def get_queryset(self):
        return (
            Order.objects
            .filter(customer=self.request.user)
            .prefetch_related("items", "status_history")
            .select_related("provider")
            .order_by("-created_at")
        )

    @transaction.atomic
    def perform_create(self, serializer):
        order = serializer.save()

        OrderStatusHistory.objects.create(
            order=order,
            status=order.status,
            changed_by=self.request.user,
        )

        if order.payment_method == Order.PaymentMethod.CASH:
            notify_order_received(order)


class CustomerOrderDetailView(generics.RetrieveAPIView):
    serializer_class = OrderSerializer
    permission_classes = [HasCustomerRole]

    def get_queryset(self):
        return (
            Order.objects
            .filter(customer=self.request.user)
            .prefetch_related("items", "status_history")
            .select_related("provider")
        )


class CustomerCancelOrderView(APIView):
    permission_classes = [HasCustomerRole]

    @transaction.atomic
    def post(self, request, order_id):
        order = get_object_or_404(
            Order,
            id=order_id,
            customer=request.user,
        )

        if order.status not in {
            Order.Status.PENDING,
            Order.Status.CONFIRMED,
        }:
            return Response(
                {
                    "detail": (
                        "This order can no longer be cancelled."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if order.payment_status == Order.PaymentStatus.PAID:
            return Response(
                {"detail": "Paid orders cannot be cancelled online. Contact support to request a refund."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        order.status = Order.Status.CANCELLED

        order.save(
            update_fields=[
                "status",
                "updated_at",
            ]
        )

        OrderStatusHistory.objects.create(
            order=order,
            status=order.status,
            changed_by=request.user,
        )

        # Notify provider.
        if order.provider:
            create_notification(
                recipient=order.provider.user,
                notification_type="order",
                title="Order cancelled",
                message=(
                    f"Order {order.order_number} "
                    f"was cancelled by the customer."
                ),
                action_url="/provider/orders",
            )

        # Notify administrators.
        notify_admins(
            notification_type="order",
            title="Order cancelled",
            message=(
                f"Order {order.order_number} "
                f"was cancelled by the customer."
            ),
            action_url="/admin/orders",
        )

        return Response(
            OrderSerializer(order).data
        )


class ProviderOrderListView(generics.ListAPIView):
    serializer_class = OrderSerializer
    permission_classes = [IsApprovedProvider]

    def get_queryset(self):
        return (
            Order.objects
            .filter(
                Q(provider=self.request.user.provider_profile)
                & (
                    Q(payment_method=Order.PaymentMethod.CASH)
                    | Q(payment_status=Order.PaymentStatus.PAID)
                )
            )
            .prefetch_related("items", "status_history")
            .select_related("customer")
            .order_by("-created_at")
        )


class AdminOrderListView(generics.ListAPIView):
    serializer_class = AdminOrderSerializer
    permission_classes = [IsAdmin]

    queryset = (
        Order.objects
        .prefetch_related("items", "status_history")
        .select_related("customer", "provider")
        .order_by("-created_at")
    )


class ProviderOrderActionView(APIView):
    permission_classes = [IsApprovedProvider]

    @transaction.atomic
    def post(self, request, order_id, action):
        order = get_object_or_404(
            Order,
            id=order_id,
            provider=request.user.provider_profile,
        )

        if (
            order.payment_method == Order.PaymentMethod.ONLINE
            and order.payment_status != Order.PaymentStatus.PAID
        ):
            return Response(
                {"detail": "This order is waiting for online payment."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        transitions = {
            "accept": (
                Order.Status.PENDING,
                Order.Status.CONFIRMED,
            ),
            "reject": (
                Order.Status.PENDING,
                Order.Status.REJECTED,
            ),
            "status": (
                None,
                request.data.get("status"),
            ),
        }

        if action not in transitions:
            return Response(
                {
                    "detail": "Unknown order action."
                },
                status=status.HTTP_404_NOT_FOUND,
            )

        current, target = transitions[action]

        if current and order.status != current:
            return Response(
                {
                    "detail": (
                        f"Only {current} orders can be "
                        f"{action}ed."
                    )
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if (
            action == "reject"
            and order.payment_status == Order.PaymentStatus.PAID
        ):
            return Response(
                {"detail": "Paid orders must be refunded before rejection."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        allowed = {
            Order.Status.CONFIRMED: {
                Order.Status.PROCESSING,
                Order.Status.CANCELLED,
            },
            Order.Status.PROCESSING: {
                Order.Status.READY,
                Order.Status.IN_PROGRESS,
            },
            Order.Status.READY: {
                Order.Status.OUT_FOR_DELIVERY,
                Order.Status.COMPLETED,
            },
            Order.Status.OUT_FOR_DELIVERY: {
                Order.Status.DELIVERED,
            },
            Order.Status.DELIVERED: {
                Order.Status.COMPLETED,
            },
            Order.Status.IN_PROGRESS: {
                Order.Status.COMPLETED,
            },
        }

        if (
            action == "status"
            and target not in allowed.get(
                order.status,
                set(),
            )
        ):
            return Response(
                {
                    "detail": "Invalid status transition."
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        if (
            action == "status"
            and target == Order.Status.CANCELLED
            and order.payment_status == Order.PaymentStatus.PAID
        ):
            return Response(
                {"detail": "Paid orders must be refunded before cancellation."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        order.status = target

        order.save(
            update_fields=[
                "status",
                "updated_at",
            ]
        )

        OrderStatusHistory.objects.create(
            order=order,
            status=order.status,
            changed_by=request.user,
        )

        provider_name = (
            order.provider.business_name
            if order.provider
            else "the provider"
        )

        # Provider accepted the order.
        if action == "accept":
            create_notification(
                recipient=order.customer,
                notification_type="order",
                title="Order accepted",
                message=(
                    f"Your order {order.order_number} "
                    f"has been accepted by "
                    f"{provider_name}."
                ),
                action_url="/customer/bookings",
            )

        # Provider rejected the order.
        elif action == "reject":
            create_notification(
                recipient=order.customer,
                notification_type="order",
                title="Order rejected",
                message=(
                    f"Your order {order.order_number} "
                    f"was rejected by "
                    f"{provider_name}."
                ),
                action_url="/customer/bookings",
            )

            notify_admins(
                notification_type="order",
                title="Order rejected",
                message=(
                    f"Order {order.order_number} "
                    f"was rejected by {provider_name}."
                ),
                action_url="/admin/orders",
            )

        # Provider changed the order status.
        elif action == "status":
            create_notification(
                recipient=order.customer,
                notification_type="order",
                title="Order status updated",
                message=(
                    f"Your order {order.order_number} "
                    f"is now "
                    f"{order.get_status_display()}."
                ),
                action_url="/customer/bookings",
            )

        return Response(
            OrderSerializer(order).data
        )


class CustomerReviewCreateView(generics.CreateAPIView):
    serializer_class = ReviewSerializer
    permission_classes = [HasCustomerRole]

    @transaction.atomic
    def perform_create(self, serializer):
        order = get_object_or_404(
            Order,
            id=self.request.data.get("order"),
            customer=self.request.user,
        )

        if order.status != Order.Status.COMPLETED:
            raise serializers.ValidationError(
                "Only completed orders can be reviewed."
            )

        review = serializer.save(
            order=order,
            customer=self.request.user,
        )

        # Notify the provider about the new review.
        if order.provider:
            create_notification(
                recipient=order.provider.user,
                notification_type="restaurant",
                title="New customer review",
                message=(
                    f"A customer submitted a "
                    f"{review.rating}-star review "
                    f"for order {order.order_number}."
                ),
                action_url="/provider/restaurant",
            )

        # Notify administrators.
        notify_admins(
            notification_type="restaurant",
            title="New customer review",
            message=(
                f"A new {review.rating}-star review "
                f"was submitted for order "
                f"{order.order_number}."
            ),
            action_url="/admin/restaurants",
        )


class PaymentInitializeView(APIView):
    permission_classes = [HasCustomerRole]

    @transaction.atomic
    def post(self, request, order_id):
        order = get_object_or_404(
            Order.objects.select_for_update(),
            id=order_id,
            customer=request.user,
        )

        if order.payment_method != Order.PaymentMethod.ONLINE:
            return Response(
                {"detail": "This order is not configured for online payment."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if order.payment_status == Order.PaymentStatus.PAID:
            return Response(
                {"detail": "This order has already been paid."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if order.status in {
            Order.Status.CANCELLED,
            Order.Status.REJECTED,
        }:
            return Response(
                {"detail": "Payment cannot be started for this order."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if order.total_amount <= 0:
            return Response(
                {"detail": "The order amount must be greater than zero."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not is_razorpay_configured():
            return Response(
                {"detail": "Online payment is not configured. Please use cash on delivery or contact support."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        if not order.gateway_order_id:
            try:
                order.gateway_order_id = create_razorpay_order(
                    order_number=order.order_number,
                    amount_paise=int(order.total_amount * 100),
                )
            except PaymentGatewayError as error:
                return Response(
                    {"detail": str(error)},
                    status=status.HTTP_502_BAD_GATEWAY,
                )

            order.save(update_fields=["gateway_order_id", "updated_at"])

        return Response(
            {
                "key_id": settings.RAZORPAY_KEY_ID,
                "gateway_order_id": order.gateway_order_id,
                "amount": int(order.total_amount * 100),
                "currency": "INR",
                "order_number": order.order_number,
            },
            status=status.HTTP_200_OK,
        )


class PaymentAvailabilityView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        return Response({"online_available": is_razorpay_configured()})


class PaymentVerifyView(APIView):
    permission_classes = [HasCustomerRole]

    @transaction.atomic
    def post(self, request, order_id):
        serializer = RazorpayPaymentVerificationSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        values = serializer.validated_data
        order = get_object_or_404(
            Order.objects.select_for_update(),
            id=order_id,
            customer=request.user,
        )

        if order.payment_status == Order.PaymentStatus.PAID:
            if order.gateway_payment_id == values["razorpay_payment_id"]:
                return Response(OrderSerializer(order).data)
            return Response(
                {"detail": "A different payment has already completed for this order."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if (
            order.payment_method != Order.PaymentMethod.ONLINE
            or not order.gateway_order_id
            or values["razorpay_order_id"] != order.gateway_order_id
        ):
            return Response(
                {"detail": "The payment does not match this order."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if order.status in {
            Order.Status.CANCELLED,
            Order.Status.REJECTED,
        }:
            return Response(
                {"detail": "Payment cannot be completed for this order."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if not is_razorpay_configured():
            return Response(
                {"detail": "Online payment is not configured."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        if not verify_razorpay_signature(
            gateway_order_id=values["razorpay_order_id"],
            payment_id=values["razorpay_payment_id"],
            signature=values["razorpay_signature"],
        ):
            return Response(
                {"detail": "Payment verification failed."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            capture_razorpay_payment(
                payment_id=values["razorpay_payment_id"],
                gateway_order_id=order.gateway_order_id,
                amount_paise=int(order.total_amount * 100),
            )
        except PaymentGatewayError as error:
            return Response(
                {"detail": str(error)},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        order.payment_status = Order.PaymentStatus.PAID
        order.gateway_payment_id = values["razorpay_payment_id"]
        order.save(
            update_fields=[
                "payment_status",
                "gateway_payment_id",
                "updated_at",
            ]
        )
        create_notification(
            recipient=order.customer,
            notification_type="payment",
            title="Payment received",
            message=f"Payment for order {order.order_number} was received.",
            action_url="/customer/bookings",
        )
        notify_order_received(order)
        return Response(OrderSerializer(order).data)


class RazorpayWebhookView(APIView):
    permission_classes = [permissions.AllowAny]

    @transaction.atomic
    def post(self, request):
        if not is_razorpay_webhook_configured():
            return Response(
                {"detail": "Razorpay webhook verification is not configured."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        signature = request.headers.get("X-Razorpay-Signature", "")
        if not signature or not verify_razorpay_webhook_signature(
            body=request.body,
            signature=signature,
        ):
            return Response(
                {"detail": "Invalid webhook signature."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            payload = json.loads(request.body)
            payment = payload["payload"]["payment"]["entity"]
        except (json.JSONDecodeError, UnicodeDecodeError, KeyError, TypeError):
            return Response(
                {"detail": "Invalid webhook payload."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if payload.get("event") != "payment.captured":
            return Response({"detail": "Event ignored."}, status=status.HTTP_200_OK)

        order = (
            Order.objects.select_for_update()
            .filter(gateway_order_id=payment.get("order_id"))
            .first()
        )
        if order is None:
            return Response({"detail": "Order not found; event ignored."}, status=status.HTTP_200_OK)

        if (
            payment.get("status") != "captured"
            or payment.get("currency") != "INR"
            or payment.get("amount") != int(order.total_amount * 100)
            or order.payment_method != Order.PaymentMethod.ONLINE
        ):
            return Response(
                {"detail": "Payment event does not match the order."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        payment_id = payment.get("id")
        if not isinstance(payment_id, str) or not payment_id:
            return Response(
                {"detail": "Payment event has no payment identifier."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        if order.payment_status == Order.PaymentStatus.PAID:
            if order.gateway_payment_id == payment_id:
                return Response({"detail": "Payment already recorded."}, status=status.HTTP_200_OK)
            return Response(
                {"detail": "A different payment has already completed for this order."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        order.payment_status = Order.PaymentStatus.PAID
        order.gateway_payment_id = payment_id
        order.save(
            update_fields=[
                "payment_status",
                "gateway_payment_id",
                "updated_at",
            ]
        )
        create_notification(
            recipient=order.customer,
            notification_type="payment",
            title="Payment received",
            message=f"Payment for order {order.order_number} was received.",
            action_url="/customer/bookings",
        )
        notify_order_received(order)
        return Response({"detail": "Payment recorded."}, status=status.HTTP_200_OK)