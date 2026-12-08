import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, CreditCard, MapPin, Phone } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  createOrder,
  getPaymentAvailability,
  type CatalogItem,
} from "../services/orders";
import type { CreateOrderInput } from "../types/order";
import { useAuthStore } from "../store/authStore";
import "./ServicePages.css";

interface CheckoutLine {
  item: CatalogItem;
  quantity: number;
}

interface CheckoutLocationState {
  items?: CheckoutLine[];
  booking?: boolean;
}

export default function GenericCheckoutPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const state = location.state as CheckoutLocationState | null;
  const items = state?.items ?? [];
  const booking = Boolean(state?.booking);
  const user = useAuthStore((current) => current.user);
  const [name, setName] = useState(
    `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim(),
  );
  const [phone, setPhone] = useState(user?.phone ?? "");
  const [address, setAddress] = useState(
    [user?.customer_profile?.address, user?.customer_profile?.city]
      .filter(Boolean)
      .join(", "),
  );
  const [date, setDate] = useState("");
  const [returnDate, setReturnDate] = useState("");
  const [notes, setNotes] = useState("");
  const [paymentMethod, setPaymentMethod] = useState<"cash" | "online">("cash");
  const [onlineAvailable, setOnlineAvailable] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const total = items.reduce(
    (sum, line) => sum + Number(line.item.price) * line.quantity,
    0,
  );

  useEffect(() => {
    void getPaymentAvailability()
      .then(setOnlineAvailable)
      .catch(() => setOnlineAvailable(false));
  }, []);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!items.length) {
      setError("Your checkout session is empty. Add items and try again.");
      return;
    }
    if (!phone.trim() || (!booking && !address.trim())) {
      setError("Enter your phone number and delivery address.");
      return;
    }
    setError("");
    setSubmitting(true);
    const itemType = items[0].item.item_type;
    const orderType =
      itemType === "product"
        ? "shopping"
        : itemType === "service"
          ? "service"
          : "booking";
    const input: CreateOrderInput = {
      order_type: orderType,
      provider: items[0].item.provider,
      delivery_address: address.trim(),
      contact_phone: phone.trim(),
      payment_method: paymentMethod,
      booking_details: booking
        ? {
            date: date || "",
            return_date: returnDate || "",
            notes: notes.trim(),
          }
        : {},
      items: items.map(({ item, quantity }) => ({
        product: item.id,
        quantity,
      })),
    };
    try {
      const order = await createOrder(input);
      navigate("/customer/payment", {
        state: { order, customerName: name, online: paymentMethod === "online" },
      });
    } catch (requestError) {
      const response = requestError as {
        response?: { data?: { detail?: string; items?: unknown } };
      };
      const itemError = response.response?.data?.items;
      setError(
        response.response?.data?.detail ??
          (typeof itemError === "string"
            ? itemError
            : "We could not place your order. Please try again."),
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (!items.length) {
    return (
      <main className="service-page">
        <h1>Nothing to check out</h1>
        <p>Choose an available listing before continuing.</p>
        <button className="primary-button" onClick={() => navigate(-1)}>Back to listings</button>
      </main>
    );
  }

  return (
    <main className="service-page checkout-page">
      <button className="back-button" onClick={() => navigate(-1)}>
        <ArrowLeft size={17} /> Back to listings
      </button>
      <section className="checkout-layout">
        <form className="travel-panel checkout-form" onSubmit={submit}>
          <span className="eyebrow">{booking ? "Booking details" : "Delivery details"}</span>
          <h1>{booking ? "Confirm your booking request" : "Where should we deliver?"}</h1>
          <label>
            <span>Your name</span>
            <input value={name} onChange={(event) => setName(event.target.value)} required />
          </label>
          <label>
            <span><Phone size={15} /> Phone number</span>
            <input
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              inputMode="tel"
              required
            />
          </label>
          <label>
            <span><MapPin size={15} /> {booking ? "Location or route details" : "Delivery address"}</span>
            <textarea
              value={address}
              onChange={(event) => setAddress(event.target.value)}
              rows={3}
              required={!booking}
            />
          </label>
          {booking && (
            <>
              <label>
                <span>Preferred date</span>
                <input type="date" value={date} onChange={(event) => setDate(event.target.value)} />
              </label>
              <label>
                <span>Return date (if applicable)</span>
                <input type="date" value={returnDate} onChange={(event) => setReturnDate(event.target.value)} />
              </label>
              <label>
                <span>Additional request</span>
                <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} maxLength={500} />
              </label>
            </>
          )}
          <fieldset>
            <legend>Payment method</legend>
            <label className="payment-option">
              <input
                type="radio"
                checked={paymentMethod === "cash"}
                onChange={() => setPaymentMethod("cash")}
              />
              Cash on delivery / pay provider directly
            </label>
            <label className="payment-option">
              <input
                type="radio"
                checked={paymentMethod === "online"}
                disabled={!onlineAvailable}
                onChange={() => setPaymentMethod("online")}
              />
              Online payment {onlineAvailable ? "(Razorpay)" : "(not configured)"}
            </label>
          </fieldset>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-button checkout-submit" type="submit" disabled={submitting}>
            <CreditCard size={17} /> {submitting ? "Placing order..." : "Place order"}
          </button>
        </form>
        <aside className="travel-panel order-summary">
          <span className="eyebrow">Order summary</span>
          {items.map(({ item, quantity }) => (
            <div className="summary-line" key={item.id}>
              <span>{item.name} × {quantity}</span>
              <span>₹{(Number(item.price) * quantity).toFixed(2)}</span>
            </div>
          ))}
          <div className="summary-total"><span>Estimated total</span><strong>₹{total.toFixed(2)}</strong></div>
          <small>The final amount is recalculated by OneHub from current catalog prices.</small>
        </aside>
      </section>
    </main>
  );
}
