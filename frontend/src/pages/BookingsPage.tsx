import { useEffect, useState } from "react";
import { CalendarDays, ClipboardList, MapPin } from "lucide-react";
import { cancelOrder, getOrders } from "../services/orders";
import type { Order } from "../types/order";
import "./ServicePages.css";

export default function BookingsPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    let timer: number | undefined;

    async function refreshOrders() {
      try {
        const result = await getOrders();
        if (active) {
          setOrders((current) => {
            const unchanged =
              current.length === result.length &&
              current.every((order, index) =>
                order.id === result[index]?.id &&
                order.updated_at === result[index]?.updated_at,
              );
            return unchanged ? current : result;
          });
          setError("");
        }
      } catch {
        if (active) setError("Your orders could not be refreshed. Please try again.");
      } finally {
        if (active) {
          setLoading(false);
          timer = window.setTimeout(() => void refreshOrders(), 5000);
        }
      }
    }

    void refreshOrders();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  const cancel = async (orderId: number) => {
    setError("");
    try {
      const updated = await cancelOrder(orderId);
      setOrders((current) =>
        current.map((order) => order.id === orderId ? updated : order),
      );
    } catch (requestError) {
      const response = requestError as {
        response?: { data?: { detail?: string } };
      };
      setError(
        response.response?.data?.detail ??
          "This order could not be cancelled. Please try again.",
      );
    }
  };

  return (
    <main className="service-page">
      <section className="service-hero service-hero--travel">
        <div>
          <span className="eyebrow">OneHub Bookings</span>
          <h1>Your orders and booking requests.</h1>
          <p>Track food, shopping, appointment, roadside and travel activity from OneHub providers.</p>
        </div>
        <CalendarDays size={46} />
      </section>
      <section className="section-heading">
        <div><span className="eyebrow">Your activity</span><h2>Orders and bookings</h2></div>
        <span>{loading ? "Loading..." : `${orders.length} records`}</span>
      </section>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!loading && orders.length === 0 ? (
        <div className="empty-state">
          <ClipboardList size={25} />
          <h3>No orders or bookings yet</h3>
          <p>Once you place an order or send a booking request, it will appear here.</p>
        </div>
      ) : (
        <div className="provider-orders">
          {orders.map((order) => (
            <article className="travel-panel provider-order" key={order.id}>
              <div>
                <span className="eyebrow">{order.order_number} · {order.order_type}</span>
                <h2>₹{order.total_amount}</h2>
                <div className="provider-order-lines">
                  {order.items.map((item) => (
                    <div className="provider-order-line" key={item.id}>
                      <span>
                        <strong>{item.item_name} × {item.quantity}</strong>
                        {item.variant_snapshot.name && (
                          <small>Size: {item.variant_snapshot.name}</small>
                        )}
                        {item.addons_snapshot.map((addon) => (
                          <small key={addon.name}>Extra: {addon.name}</small>
                        ))}
                      </span>
                      <span>₹{item.subtotal}</span>
                    </div>
                  ))}
                </div>
                {order.provider_name && <small>{order.provider_name}</small>}
                {order.delivery_address && (
                  <p><MapPin size={14} /> {order.delivery_address}</p>
                )}
                {typeof order.booking_details?.date === "string" && order.booking_details.date && (
                  <p>Requested date: {order.booking_details.date}</p>
                )}
                {typeof order.booking_details?.notes === "string" && order.booking_details.notes && (
                  <p>Request notes: {order.booking_details.notes}</p>
                )}
                <strong>
                  {order.status.replaceAll("_", " ")} · payment {order.payment_status}
                </strong>
                {order.status_history && order.status_history.length > 0 && (
                  <small>
                    Progress: {order.status_history
                      .map((entry) => entry.status.replaceAll("_", " "))
                      .join(" → ")}
                  </small>
                )}
                <small>Order status refreshes automatically every 5 seconds.</small>
              </div>
              {["pending", "confirmed"].includes(order.status) && (
                <button className="secondary-button" onClick={() => void cancel(order.id)}>
                  Cancel order
                </button>
              )}
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
