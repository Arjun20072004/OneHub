import base64
import hashlib
import hmac
import json
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen

from django.conf import settings


class PaymentGatewayError(Exception):
    pass


def is_razorpay_configured():
    return bool(
        getattr(settings, "RAZORPAY_KEY_ID", "")
        and getattr(settings, "RAZORPAY_KEY_SECRET", "")
    )

def is_razorpay_webhook_configured():
    return bool(getattr(settings, "RAZORPAY_WEBHOOK_SECRET", ""))


def create_razorpay_order(*, order_number, amount_paise):
    data = razorpay_request(
        "POST",
        "/orders",
        {
            "amount": amount_paise,
            "currency": "INR",
            "receipt": order_number,
        },
        failure_message="Razorpay could not initialize this payment.",
    )

    gateway_order_id = data.get("id")
    if not isinstance(gateway_order_id, str) or not gateway_order_id:
        raise PaymentGatewayError(
            "Razorpay returned an invalid order identifier."
        )

    return gateway_order_id


def capture_razorpay_payment(
    *,
    payment_id,
    gateway_order_id,
    amount_paise,
):
    payment = razorpay_request(
        "GET",
        f"/payments/{payment_id}",
        failure_message="Razorpay could not verify this payment.",
    )

    if (
        payment.get("order_id") != gateway_order_id
        or payment.get("amount") != amount_paise
        or payment.get("currency") != "INR"
    ):
        raise PaymentGatewayError(
            "The payment details do not match this order."
        )

    if payment.get("status") == "authorized":
        payment = razorpay_request(
            "POST",
            f"/payments/{payment_id}/capture",
            {"amount": amount_paise, "currency": "INR"},
            failure_message="Razorpay could not capture this payment.",
        )

    if (
        payment.get("status") != "captured"
        or payment.get("order_id") != gateway_order_id
        or payment.get("amount") != amount_paise
        or payment.get("currency") != "INR"
    ):
        raise PaymentGatewayError(
            "Razorpay has not captured the expected payment."
        )


def razorpay_request(method, path, payload=None, failure_message=None):
    credentials = (
        f"{settings.RAZORPAY_KEY_ID}:{settings.RAZORPAY_KEY_SECRET}"
    ).encode("utf-8")
    authorization = base64.b64encode(credentials).decode("ascii")
    body = json.dumps(payload).encode("utf-8") if payload is not None else None
    request = Request(
        f"https://api.razorpay.com/v1{path}",
        data=body,
        headers={
            "Authorization": f"Basic {authorization}",
            "Content-Type": "application/json",
        },
        method=method,
    )

    try:
        with urlopen(request, timeout=15) as response:
            data = json.loads(response.read())
    except HTTPError as error:
        raise PaymentGatewayError(
            failure_message or "Razorpay rejected the payment request."
        ) from error
    except (URLError, TimeoutError, OSError) as error:
        raise PaymentGatewayError(
            "Razorpay is temporarily unavailable."
        ) from error
    except (UnicodeDecodeError, json.JSONDecodeError) as error:
        raise PaymentGatewayError(
            "Razorpay returned an invalid response."
        ) from error

    if not isinstance(data, dict):
        raise PaymentGatewayError(
            "Razorpay returned an invalid response."
        )
    return data


def verify_razorpay_signature(*, gateway_order_id, payment_id, signature):
    message = f"{gateway_order_id}|{payment_id}".encode("utf-8")
    expected_signature = hmac.new(
        settings.RAZORPAY_KEY_SECRET.encode("utf-8"),
        message,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected_signature, signature)


def verify_razorpay_webhook_signature(*, body, signature):
    expected_signature = hmac.new(
        settings.RAZORPAY_WEBHOOK_SECRET.encode("utf-8"),
        body,
        hashlib.sha256,
    ).hexdigest()
    return hmac.compare_digest(expected_signature, signature)
