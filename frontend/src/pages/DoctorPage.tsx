import { useEffect, useState } from "react";
import { CalendarCheck, MapPin, Search, Stethoscope } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getCatalogItems, type CatalogItem } from "../services/orders";
import "./ServicePages.css";

const healthKeywords = ["doctor", "health", "medical", "clinic", "hospital", "appointment"];

export default function DoctorPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get("search") ?? "";
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void getCatalogItems("service", query.trim())
      .then((catalog) => {
        if (active) {
          setItems(catalog.filter((item) =>
            healthKeywords.some((word) =>
              `${item.category} ${item.name} ${item.description}`.toLowerCase().includes(word),
            ),
          ));
        }
      })
      .catch(() => {
        if (active) setError("Healthcare listings could not be loaded. Please try again.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query]);

  return (
    <main className="service-page">
      <section className="service-hero service-hero--food">
        <div>
          <span className="eyebrow">OneHub Doctor Care</span>
          <h1>Find care from local providers.</h1>
          <p>Search healthcare services and submit an appointment request directly to the listed provider.</p>
        </div>
        <Stethoscope size={46} />
      </section>
      <div className="service-toolbar">
        <label className="search-field">
          <Search size={18} />
          <input
            value={query}
            onChange={(event) => {
              const next = new URLSearchParams(searchParams);
              if (event.target.value) next.set("search", event.target.value);
              else next.delete("search");
              setSearchParams(next, { replace: true });
              setLoading(true);
              setError("");
            }}
            placeholder="Search doctors, clinics or specialties"
          />
        </label>
        <div className="location-pill" style={{ color: "#173e35", borderColor: "#c9d7d2", marginTop: 18, width: "fit-content" }}>
          <MapPin size={16} /> Listings from approved OneHub providers
        </div>
      </div>
      <section className="section-heading">
        <div><span className="eyebrow">Healthcare listings</span><h2>Available services</h2></div>
        <span>{loading ? "Loading..." : `${items.length} listings`}</span>
      </section>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!loading && items.length === 0 ? (
        <div className="empty-state">
          <Stethoscope size={25} />
          <h3>No healthcare listings yet</h3>
          <p>Approved providers can publish healthcare services in their catalog.</p>
        </div>
      ) : (
        <div className="catalog-grid">
          {items.map((item) => (
            <article className="catalog-card" key={item.id}>
              <div className="food-art"><Stethoscope size={38} /></div>
              <div className="catalog-card__body">
                <span className="eyebrow">{item.category}</span>
                <h3>{item.name}</h3>
                <p>{item.description}</p>
                <small>{item.provider_name}</small>
                <strong>₹{item.price}</strong>
                <button
                  className="primary-button"
                  onClick={() => navigate("/customer/checkout", {
                    state: { items: [{ item, quantity: 1 }], booking: true },
                  })}
                >
                  <CalendarCheck size={16} /> Request appointment
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </main>
  );
}
