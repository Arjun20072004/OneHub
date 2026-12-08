import { useEffect, useState } from "react";
import { Fuel, MapPin, Search, ShieldCheck, Wrench } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getCatalogItems, type CatalogItem } from "../services/orders";
import "./ServicePages.css";

const roadsideKeywords = [
  "mechanic",
  "roadside",
  "fuel",
  "towing",
  "tow",
  "tyre",
  "tire",
  "vehicle",
  "automotive",
  "repair",
];

export default function MechanicPage() {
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
            roadsideKeywords.some((word) =>
              `${item.category} ${item.name} ${item.description}`.toLowerCase().includes(word),
            ),
          ));
        }
      })
      .catch(() => {
        if (active) setError("Roadside service listings could not be loaded. Please try again.");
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
          <span className="eyebrow">OneHub On The Move</span>
          <h1>Request help from local service providers.</h1>
          <p>Browse available vehicle and roadside services. Your request is sent to the provider listed on the service.</p>
        </div>
        <MapPin size={46} />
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
            placeholder="Search fuel, towing, tyre or repair"
          />
        </label>
      </div>
      <section className="section-heading">
        <div><span className="eyebrow">Approved local providers</span><h2>Roadside services</h2></div>
        <span>{loading ? "Loading..." : `${items.length} services`}</span>
      </section>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!loading && items.length === 0 ? (
        <div className="empty-state">
          <Wrench size={25} />
          <h3>No roadside services listed yet</h3>
          <p>Approved providers can publish roadside services in their catalog.</p>
        </div>
      ) : (
        <div className="catalog-grid">
          {items.map((item) => {
            const Icon = /fuel|petrol|diesel/i.test(`${item.category} ${item.name}`)
              ? Fuel
              : /tow|vehicle|repair|tyre|tire/i.test(`${item.category} ${item.name}`)
                ? Wrench
                : ShieldCheck;
            return (
              <article className="catalog-card" key={item.id}>
                <div className="stay-art"><Icon size={38} /></div>
                <div className="catalog-card__body">
                  <span className="eyebrow">{item.category}</span>
                  <h3>{item.name}</h3>
                  <p>{item.description}</p>
                  <small>{item.provider_name}</small>
                  <strong>₹{item.price}</strong>
                  <button
                    className="primary-button"
                    onClick={() => navigate("/customer/checkout", {
                      state: { items: [{ item, quantity: 1 }] },
                    })}
                  >
                    <Wrench size={16} /> Request service
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </main>
  );
}
