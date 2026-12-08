import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { ArrowLeft, CreditCard, MapPin, Phone, User } from "lucide-react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import { createOrder, getPaymentAvailability } from "../services/orders";
import type { MenuItem } from "../services/food";
import "./ServicePages.css";

type PaymentMethod = "cash" | "online";
type CheckoutLine = {
  item: MenuItem;
  quantity: number;
  variantId?: number;
  addonIds: number[];
};

export default function FoodCheckoutPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { restaurantId } = useParams();
  const state = location.state as {
    cart?: CheckoutLine[];
    total?: number;
    restaurantName?: string;
  } | null;
  const cart = state?.cart ?? [];
  const total = cart.reduce((sum, line) => {
    const variant = line.item.variants.find(
      (option) => option.id === line.variantId,
    );
    const addons = line.item.addons.filter((option) =>
      line.addonIds.includes(option.id),
    );
    return (
      sum +
      (Number(line.item.price) +
        Number(variant?.price_delta ?? 0) +
        addons.reduce((addonTotal, addon) => addonTotal + Number(addon.price), 0)) *
        line.quantity
    );
  }, 0);
  const [form, setForm] = useState({
    name: "",
    phone: "",
    address: "",
    payment: "cash" as PaymentMethod,
  });
  const [error, setError] = useState("");
  const [onlineAvailable, setOnlineAvailable] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void getPaymentAvailability()
      .then(setOnlineAvailable)
      .catch(() => setOnlineAvailable(false));
  }, []);

  const update = (field: "name" | "phone" | "address", value: string) =>
    setForm((current) => ({ ...current, [field]: value }));

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form.name.trim() || !form.phone.trim() || !form.address.trim() || !cart.length) {
      setError("Please complete your details and select at least one item.");
      return;
    }
    setError("");
    setSubmitting(true);
    try {
      const order = await createOrder({
        order_type: "food",
        delivery_address: form.address.trim(),
        contact_phone: form.phone.trim(),
        payment_method: form.payment,
        items: cart.map((line) => ({
          menu_item: line.item.id,
          quantity: line.quantity,
          variant_id: line.variantId,
          addon_ids: line.addonIds,
        })),
      });
      navigate(`/customer/food/${restaurantId}/payment`, {
        state: {
          order,
          customerName: form.name.trim(),
          online: form.payment === "online",
        },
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

  return (
    <main className="service-page checkout-page">
      <button className="back-button" onClick={() => navigate(-1)}>
        <ArrowLeft size={17} /> Back to menu
      </button>
      <section className="checkout-layout">
        <form className="travel-panel checkout-form" onSubmit={submit}>
          <span className="eyebrow">Delivery details</span>
          <h1>Where should we deliver?</h1>
          <p className="muted">{state?.restaurantName || "OneHub Food"} · {cart.length} selected items</p>
          <label>
            <span><User size={15} /> Full name</span>
            <input value={form.name} onChange={(event) => update("name", event.target.value)} required />
          </label>
          <label>
            <span><Phone size={15} /> Phone number</span>
            <input
              value={form.phone}
              onChange={(event) => update("phone", event.target.value)}
              placeholder="10-digit mobile number"
              inputMode="tel"
              required
            />
          </label>
          <label>
            <span><MapPin size={15} /> Delivery address</span>
            <textarea
              value={form.address}
              onChange={(event) => update("address", event.target.value)}
              placeholder="House number, street, landmark and area"
              rows={4}
              required
            />
          </label>
          <fieldset>
            <legend>Mode of payment</legend>
            <label className="payment-option">
              <input type="radio" checked={form.payment === "cash"} onChange={() => setForm((current) => ({ ...current, payment: "cash" }))} />
              Cash on delivery
            </label>
            <label className="payment-option">
              <input
                type="radio"
                checked={form.payment === "online"}
                disabled={!onlineAvailable}
                onChange={() => setForm((current) => ({ ...current, payment: "online" }))}
              />
              Online payment {onlineAvailable ? "(Razorpay)" : "(not configured)"}
            </label>
          </fieldset>
          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="primary-button checkout-submit" type="submit" disabled={submitting}>
            <CreditCard size={17} />
            {submitting ? "Placing order..." : form.payment === "cash" ? "Place cash-on-delivery order" : "Continue to payment"}
          </button>
        </form>
        <aside className="travel-panel order-summary">
          <span className="eyebrow">Order summary</span>
          <h2>{state?.restaurantName || "Food order"}</h2>
          {cart.map((line) => (
            <div
              className="summary-line"
              key={`${line.item.id}-${line.variantId}-${line.addonIds.join(",")}`}
            >
              <span>
                {line.item.name} × {line.quantity}
                {line.variantId && (
                  <small>
                    {line.item.variants.find((variant) => variant.id === line.variantId)?.name}
                  </small>
                )}
                {line.addonIds.map((addonId) => {
                  const addon = line.item.addons.find((option) => option.id === addonId);
                  return addon ? <small key={addon.id}>+ {addon.name}</small> : null;
                })}
              </span>
              <span>
                ₹{(
                  (Number(line.item.price) +
                    Number(
                      line.item.variants.find((variant) => variant.id === line.variantId)
                        ?.price_delta ?? 0,
                    ) +
                    line.item.addons
                      .filter((addon) => line.addonIds.includes(addon.id))
                      .reduce((addonTotal, addon) => addonTotal + Number(addon.price), 0)) *
                  line.quantity
                ).toFixed(2)}
              </span>
            </div>
          ))}
          <div className="summary-total"><span>Estimated total</span><strong>₹{total.toFixed(2)}</strong></div>
          <small>Final total is recalculated securely by OneHub.</small>
        </aside>
      </section>
    </main>
  );
}
