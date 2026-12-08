import { useEffect, useMemo, useState } from "react";
import {
  ArrowRight,
  CalendarDays,
  Search,
  ShoppingBag,
  Stethoscope,
  Utensils,
  Wrench,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getRestaurants, type Restaurant } from "../services/food";
import { getCatalogItems, type CatalogItem } from "../services/orders";
import "./ServicePages.css";

const quickSearches = ["Biryani", "Doctor near me", "Fuel delivery", "Hotels"];

function getCatalogDestination(item: CatalogItem): {
  path: string;
  icon: LucideIcon;
  detail: string;
} | null {
  if (item.item_type === "product") {
    return {
      path: `/customer/shopping?search=${encodeURIComponent(`${item.category} ${item.name}`)}`,
      icon: ShoppingBag,
      detail: item.category,
    };
  }
  if (item.item_type === "booking") {
    return {
      path: `/customer/travel?search=${encodeURIComponent(`${item.category} ${item.name}`)}`,
      icon: CalendarDays,
      detail: item.category,
    };
  }
  const text = `${item.category} ${item.name}`.toLowerCase();
  if (/doctor|health|medical|clinic|hospital|appointment/.test(text)) {
    return {
      path: `/customer/doctor?search=${encodeURIComponent(`${item.category} ${item.name}`)}`,
      icon: Stethoscope,
      detail: item.category,
    };
  }
  if (/mechanic|roadside|fuel|towing|vehicle|repair|tyre|tire/.test(text)) {
    return {
      path: `/customer/mechanic?search=${encodeURIComponent(`${item.category} ${item.name}`)}`,
      icon: Wrench,
      detail: item.category,
    };
  }
  return { path: "/customer/checkout", icon: Wrench, detail: item.category || "Service" };
}

function isAppointmentListing(item: CatalogItem): boolean {
  return /doctor|health|medical|clinic|hospital|appointment|cardio|skin|dental/i.test(
    `${item.name} ${item.category} ${item.description}`,
  );
}

export default function SearchPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get("search") ?? "";
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const navigate = useNavigate();

  useEffect(() => {
    const search = query.trim();
    if (!search) return;

    let active = true;
    void Promise.allSettled([
      getRestaurants(search),
      getCatalogItems(undefined, search),
    ])
      .then(([restaurantResult, catalogResult]) => {
        if (!active) return;
        const failed = restaurantResult.status === "rejected" && catalogResult.status === "rejected";
        setError(failed ? "Search is temporarily unavailable. Please try again." : "");
        setRestaurants(restaurantResult.status === "fulfilled" ? restaurantResult.value : []);
        setCatalog(catalogResult.status === "fulfilled" ? catalogResult.value : []);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [query]);

  const serviceResults = useMemo(
    () => catalog
      .map((item) => ({ item, destination: getCatalogDestination(item) }))
      .filter((result): result is {
        item: CatalogItem;
        destination: NonNullable<ReturnType<typeof getCatalogDestination>>;
      } => result.destination !== null),
    [catalog],
  );
  const count = restaurants.length + serviceResults.length;

  return (
    <main className="service-page search-page">
      <section className="search-intro">
        <span className="eyebrow">OneHub Search</span>
        <h1>What are you looking for?</h1>
        <p>Search restaurants, products, services and travel listings published on OneHub.</p>
        <label className="search-field search-field--large">
          <Search size={22} />
          <input
            autoFocus
            value={query}
            onChange={(event) => {
              const value = event.target.value;
              const next = new URLSearchParams(searchParams);
              if (value) {
                next.set("search", value);
              } else {
                next.delete("search");
              }
              setSearchParams(next, { replace: true });
              setLoading(Boolean(value.trim()));
              setError("");
              if (!value.trim()) {
                setRestaurants([]);
                setCatalog([]);
              }
            }}
            placeholder="Try “biryani”, “doctor”, or “fuel delivery”"
          />
        </label>
      </section>
      {!query && (
        <section className="quick-searches">
          <span className="eyebrow">Popular searches</span>
          <div className="chip-row">
            {quickSearches.map((item) => (
              <button
                className="chip"
                key={item}
                onClick={() => setSearchParams({ search: item }, { replace: true })}
              >
                {item}
              </button>
            ))}
          </div>
        </section>
      )}
      {query && (
        <>
          <section className="section-heading">
            <div><span className="eyebrow">Results for</span><h2>{query}</h2></div>
            <span>{loading ? "Searching..." : `${count} matches`}</span>
          </section>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="search-results">
            {serviceResults.map(({ item, destination }) => {
              const Icon = destination.icon;
              return (
                <button
                  className="search-result"
                  key={`catalog-${item.id}`}
                  onClick={() => {
                    if (item.item_type === "product") {
                      navigate(destination.path);
                      return;
                    }
                    navigate("/customer/checkout", {
                      state: {
                        items: [{ item, quantity: 1 }],
                        booking:
                          item.item_type === "booking" ||
                          isAppointmentListing(item),
                      },
                    });
                  }}
                >
                  <span className="search-result__icon"><Icon size={21} /></span>
                  <span>
                    <strong>{item.name}</strong>
                    <small>{destination.detail} · ₹{item.price} · {item.provider_name}</small>
                  </span>
                  <ArrowRight size={18} />
                </button>
              );
            })}
            {restaurants.map((restaurant) => (
              <button
                className="search-result"
                key={`restaurant-${restaurant.id}`}
                onClick={() => navigate(`/customer/food/${restaurant.id}`)}
              >
                <span className="search-result__icon"><Utensils size={21} /></span>
                <span>
                  <strong>{restaurant.name}</strong>
                  <small>{restaurant.cuisine} · {restaurant.delivery_minutes} min · ★ {restaurant.rating}</small>
                </span>
                <ArrowRight size={18} />
              </button>
            ))}
            {!loading && count === 0 && !error && (
              <div className="empty-state">
                <Search size={25} />
                <h3>No matching listings</h3>
                <p>Try a different search or check back when providers add more listings.</p>
              </div>
            )}
          </div>
        </>
      )}
    </main>
  );
}
