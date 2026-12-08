import { useEffect, useMemo, useState } from "react";
import { Bus, CalendarDays, Hotel, Map, Plane, Search, TrainFront } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getCatalogItems, type CatalogItem } from "../services/orders";
import "./ServicePages.css";

const modes = [
  { label: "Flights", keywords: ["flight", "air"], icon: Plane },
  { label: "Trains", keywords: ["train", "rail"], icon: TrainFront },
  { label: "Bus", keywords: ["bus", "coach"], icon: Bus },
  { label: "Hotels", keywords: ["hotel", "stay", "room"], icon: Hotel },
  { label: "Holiday packages", keywords: ["holiday", "package", "tour"], icon: Map },
];

export default function TravelPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialSearch = searchParams.get("search") ?? "";
  const [mode, setMode] = useState(
    modes.find((entry) =>
      entry.keywords.some((keyword) =>
        initialSearch.toLowerCase().includes(keyword),
      ),
    )?.label ?? "Hotels",
  );
  const query = searchParams.get("search") ?? "";
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void getCatalogItems("booking", query.trim())
      .then((catalog) => {
        if (active) setItems(catalog);
      })
      .catch(() => {
        if (active) setError("Travel listings could not be loaded. Please try again.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query]);

  const visible = useMemo(() => {
    const selected = modes.find((entry) => entry.label === mode);
    return items.filter((item) =>
      selected?.keywords.some((keyword) =>
        `${item.category} ${item.name} ${item.description}`.toLowerCase().includes(keyword),
      ),
    );
  }, [items, mode]);

  const selectedMode = modes.find((entry) => entry.label === mode) ?? modes[3];
  const ModeIcon = selectedMode.icon;

  return (
    <main className="service-page">
      <section className="service-hero service-hero--travel">
        <div>
          <span className="eyebrow">OneHub Travel & Stay</span>
          <h1>Book travel from local providers.</h1>
          <p>Browse live OneHub listings. Availability and booking requests are managed by the provider.</p>
        </div>
        <div className="travel-icons"><Plane /><TrainFront /><Bus /><Hotel /></div>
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
            placeholder="Search trips, stays or destinations"
          />
        </label>
        <div className="chip-row">
          {modes.map((entry) => (
            <button
              className={mode === entry.label ? "chip chip--active" : "chip"}
              key={entry.label}
              onClick={() => setMode(entry.label)}
            >
              {entry.label}
            </button>
          ))}
        </div>
      </div>
      <section className="section-heading">
        <div><span className="eyebrow"><CalendarDays size={14} /> Provider listings</span><h2>{mode}</h2></div>
        <span>{loading ? "Loading..." : `${visible.length} listings`}</span>
      </section>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!loading && visible.length === 0 ? (
        <div className="empty-state">
          <ModeIcon size={25} />
          <h3>No {mode.toLowerCase()} available yet</h3>
          <p>Approved providers can publish travel and stay listings in their catalog.</p>
        </div>
      ) : (
        <div className="catalog-grid">
          {visible.map((item) => {
            const Icon = selectedMode.icon;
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
                      state: { items: [{ item, quantity: 1 }], booking: true },
                    })}
                  >
                    <CalendarDays size={16} /> Request booking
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
