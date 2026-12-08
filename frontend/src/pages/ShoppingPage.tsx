import { useEffect, useState } from "react";
import { Search, ShoppingCart, Smartphone, Shirt, Home, Sparkles } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getCatalogItems, type CatalogItem } from "../services/orders";
import "./ServicePages.css";

interface CartLine {
  item: CatalogItem;
  quantity: number;
}

function getProductIcon(category: string) {
  const normalized = category.toLowerCase();
  if (normalized.includes("mobile")) return Smartphone;
  if (normalized.includes("fashion")) return Shirt;
  if (normalized.includes("home")) return Home;
  if (normalized.includes("electronics")) return Sparkles;
  return ShoppingCart;
}

export default function ShoppingPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const query = searchParams.get("search") ?? "";
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    void getCatalogItems("product", query.trim())
      .then((catalog) => {
        if (active) setItems(catalog);
      })
      .catch(() => {
        if (active) setError("Products could not be loaded. Please try again.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [query]);

  const addToCart = (item: CatalogItem) => {
    if (cart.length > 0 && cart[0].item.provider !== item.provider) {
      setError("Checkout supports one provider per order. Finish this cart before adding another provider's item.");
      return;
    }
    setError("");
    setCart((current) => {
      const existing = current.find((line) => line.item.id === item.id);
      return existing
        ? current.map((line) =>
            line.item.id === item.id
              ? { ...line, quantity: line.quantity + 1 }
              : line,
          )
        : [...current, { item, quantity: 1 }];
    });
  };

  const total = cart.reduce(
    (sum, line) => sum + Number(line.item.price) * line.quantity,
    0,
  );

  return (
    <main className="service-page">
      <section className="service-hero service-hero--travel">
        <div>
          <span className="eyebrow">OneHub Shopping</span>
          <h1>Shop from local providers.</h1>
          <p>Browse available products published by approved OneHub providers.</p>
        </div>
        <ShoppingCart size={46} />
      </section>
      <div className="service-toolbar">
        <label className="search-field">
          <Search size={18} />
          <input
            value={query}
            onChange={(event) => {
              const next = new URLSearchParams(searchParams);
              if (event.target.value) {
                next.set("search", event.target.value);
              } else {
                next.delete("search");
              }
              setSearchParams(next, { replace: true });
              setLoading(true);
              setError("");
            }}
            placeholder="Search products, brands or categories"
          />
        </label>
      </div>
      <section className="section-heading">
        <div>
          <span className="eyebrow">Available products</span>
          <h2>Marketplace</h2>
        </div>
        <span>{loading ? "Loading..." : `${items.length} products`}</span>
      </section>
      {error && <p className="form-error" role="alert">{error}</p>}
      {!loading && items.length === 0 ? (
        <div className="empty-state">
          <ShoppingCart size={25} />
          <h3>No products listed yet</h3>
          <p>Approved providers can publish products from their provider catalog.</p>
        </div>
      ) : (
        <div className="catalog-grid">
          {items.map((item) => {
            const Icon = getProductIcon(item.category);
            return (
              <article className="catalog-card" key={item.id}>
                <div className="stay-art"><Icon size={36} /></div>
                <div className="catalog-card__body">
                  <span className="eyebrow">{item.category}</span>
                  <h3>{item.name}</h3>
                  <p>{item.description}</p>
                  <small>{item.provider_name || "OneHub marketplace"}</small>
                  <strong>₹{item.price}</strong>
                  <button className="primary-button" onClick={() => addToCart(item)}>
                    <ShoppingCart size={16} /> Add to cart
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
      {cart.length > 0 && (
        <div className="sticky-cart">
          <span><ShoppingCart size={17} /> {cart.reduce((sum, line) => sum + line.quantity, 0)} items · ₹{total.toFixed(2)}</span>
          <button
            className="primary-button"
            onClick={() => navigate("/customer/checkout", { state: { items: cart } })}
          >
            Checkout
          </button>
          <button className="secondary-button" onClick={() => setCart([])}>Clear cart</button>
        </div>
      )}
    </main>
  );
}
