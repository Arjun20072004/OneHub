import { useState } from "react";
import { CheckCircle2, Clock3, CreditCard, MapPin } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import type { Order } from "../types/order";
import {
  initializeOrderPayment,
  verifyOrderPayment,
  type RazorpayPaymentResponse,
} from "../services/orders";
import "./ServicePages.css";

interface RazorpayError {
  error?: { description?: string };
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  order_id: string;
  name: string;
  description: string;
  handler: (response: RazorpayPaymentResponse) => void;
  modal: { ondismiss: () => void };
}

interface RazorpayInstance {
  open(): void;
  on(event: "payment.failed", handler: (response: RazorpayError) => void): void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

let razorpayScriptPromise: Promise<void> | null = null;

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve();
  if (razorpayScriptPromise) return razorpayScriptPromise;

  razorpayScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.async = true;
    script.onload = () => resolve();
    script.onerror = () => {
      razorpayScriptPromise = null;
      reject(new Error("Razorpay checkout could not be loaded."));
    };
    document.body.appendChild(script);
  });
  return razorpayScriptPromise;
}

function getErrorMessage(error: unknown): string {
  const response = error as {
    response?: { data?: { detail?: string } };
  };
  return (
    response.response?.data?.detail ??
    (error instanceof Error ? error.message : "Payment could not be completed.")
  );
}

export default function FoodPaymentPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as {
    order?: Order;
    customerName?: string;
    online?: boolean;
  } | null;
  const [order, setOrder] = useState(state?.order ?? null);
  const [paid, setPaid] = useState(state?.order?.payment_status === "paid");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const pay = async () => {
    if (!order) return;
    setLoading(true);
    setError("");
    try {
      const payment = await initializeOrderPayment(order.id);
      await loadRazorpay();
      if (!window.Razorpay) {
        throw new Error("Razorpay checkout is unavailable in this browser.");
      }

      const checkout = new window.Razorpay({
        key: payment.key_id,
        amount: payment.amount,
        currency: payment.currency,
        order_id: payment.gateway_order_id,
        name: "OneHub",
        description: `Order ${payment.order_number}`,
        handler: async (response) => {
          try {
            const confirmedOrder = await verifyOrderPayment(
              order.id,
              response,
            );
            setOrder(confirmedOrder);
            setPaid(confirmedOrder.payment_status === "paid");
            setError(
              confirmedOrder.payment_status === "paid"
                ? ""
                : "Payment is not confirmed yet. Please check your bookings.",
            );
          } catch (verificationError) {
            setError(getErrorMessage(verificationError));
          } finally {
            setLoading(false);
          }
        },
        modal: {
          ondismiss: () => setLoading(false),
        },
      });

      checkout.on("payment.failed", (response) => {
        setError(
          response.error?.description ??
            "The payment did not complete. You can try again.",
        );
        setLoading(false);
      });
      checkout.open();
    } catch (paymentError) {
      setError(getErrorMessage(paymentError));
      setLoading(false);
    }
  };

  if (!order) {
    return (
      <main className="service-page">
        <h1>Order details unavailable</h1>
        <button className="primary-button" onClick={() => navigate("/customer/food")}>
          Browse restaurants
        </button>
      </main>
    );
  }

  const online = state?.online ?? order.payment_method === "online";

  return (
    <main className="service-page confirmation-page">
      <section className="confirmation-card">
        <div className="success-icon"><CheckCircle2 size={48} /></div>
        <span className="eyebrow">
          {online ? (paid ? "Payment confirmed" : "Payment pending") : "Order placed"}
        </span>
        <h1>
          {online
            ? paid
              ? "Your payment is complete"
              : "Complete your payment"
            : "Your order has been placed"}
        </h1>
        <div className="order-id">Order ID <strong>{order.order_number}</strong></div>
        {online && !paid ? (
          <>
            <p>Pay securely using Razorpay. Your order will remain unpaid until the server confirms the captured payment.</p>
            <button className="primary-button" onClick={() => void pay()} disabled={loading}>
              <CreditCard size={17} />
              {loading ? "Opening secure checkout..." : `Pay ₹${order.total_amount}`}
            </button>
            {error && <p className="form-error" role="alert">{error}</p>}
          </>
        ) : (
          <>
            <p>
              {paid
                ? `Your payment is confirmed. ${order.provider_name ? `Your order has been sent to ${order.provider_name}.` : "Your provider has been notified."}`
                : `Thank you, ${state?.customerName || "customer"}. Pay cash when your order arrives.`}
            </p>
            <div className="delivery-info">
              <div><Clock3 size={20} /><span>Order status<strong>{order.status.replaceAll("_", " ")}</strong></span></div>
              <div><MapPin size={20} /><span>Delivering to<strong>{order.delivery_address || "Address not provided"}</strong></span></div>
            </div>
          </>
        )}
        <button className="secondary-button" onClick={() => navigate("/customer/bookings")}>
          View my bookings
        </button>
      </section>
    </main>
  );
}
