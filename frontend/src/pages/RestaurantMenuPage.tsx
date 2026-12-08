import { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Minus,
  Plus,
  ShoppingBag,
  Star,
  X,
} from "lucide-react";
import { useNavigate, useParams } from "react-router-dom";
import { getRestaurant } from "../services/food";
import type { MenuItem, RestaurantDetail } from "../services/food";
import "./ServicePages.css";

type CartLine = {
  item: MenuItem;
  quantity: number;
  variantId?: number;
  addonIds: number[];
};

function getLineKey(line: CartLine): string {
  return `${line.item.id}:${line.variantId ?? ""}:${[...line.addonIds]
    .sort((left, right) => left - right)
    .join(",")}`;
}

export default function RestaurantMenuPage() {
  const navigate = useNavigate();
  const { restaurantId } = useParams();
  const [restaurant, setRestaurant] = useState<RestaurantDetail | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [error, setError] = useState("");
  const [customizing, setCustomizing] = useState<MenuItem | null>(null);
  const [variantId, setVariantId] = useState<number | undefined>();
  const [addonIds, setAddonIds] = useState<number[]>([]);

  useEffect(() => {
    const id = Number(restaurantId);
    if (!Number.isInteger(id)) return;
    getRestaurant(id)
      .then(setRestaurant)
      .catch(() => setError("Restaurant menu could not be loaded."));
  }, [restaurantId]);

  const allItems = useMemo(
    () => restaurant?.categories.flatMap((category) => category.items) || [],
    [restaurant],
  );
  const totalItems = cart.reduce((sum, line) => sum + line.quantity, 0);

  function getPrice(item: MenuItem, selectedVariantId?: number, selectedAddonIds: number[] = []) {
    const variant = item.variants.find(
      (option) => option.id === selectedVariantId && option.is_available,
    );
    const addons = item.addons.filter(
      (option) => selectedAddonIds.includes(option.id) && option.is_available,
    );
    return (
      Number(item.price) +
      Number(variant?.price_delta || 0) +
      addons.reduce((sum, option) => sum + Number(option.price), 0)
    );
  }

  const total = cart.reduce(
    (sum, line) =>
      sum + getPrice(line.item, line.variantId, line.addonIds) * line.quantity,
    0,
  );

  function openCustomizer(item: MenuItem) {
    setError("");
    setCustomizing(item);
    setVariantId(undefined);
    setAddonIds([]);
  }

  function addCustomizedItem() {
    if (!customizing) return;
    const variants = customizing.variants.filter((option) => option.is_available);
    if (variants.length > 0 && !variantId) {
      setError("Choose an available size or variant before adding this item.");
      return;
    }

    const line: CartLine = {
      item: customizing,
      quantity: 1,
      variantId,
      addonIds,
    };
    const lineKey = getLineKey(line);
    setCart((current) => {
      const existing = current.find((entry) => getLineKey(entry) === lineKey);
      return existing
        ? current.map((entry) =>
            getLineKey(entry) === lineKey
              ? { ...entry, quantity: entry.quantity + 1 }
              : entry,
          )
        : [...current, line];
    });
    setCustomizing(null);
    setError("");
  }

  function changeQuantity(itemId: number, amount: number) {
    setCart((current) => {
      const index = current.findIndex((line) => line.item.id === itemId);
      if (index < 0) return current;
      return current
        .map((line, lineIndex) =>
          lineIndex === index
            ? { ...line, quantity: Math.max(0, line.quantity + amount) }
            : line,
        )
        .filter((line) => line.quantity > 0);
    });
  }

  if (!Number.isInteger(Number(restaurantId)) || error === "Restaurant menu could not be loaded.") {
    return (
      <main className="service-page">
        <button className="back-button" onClick={() => navigate("/customer/food")}>
          <ArrowLeft size={17} /> Back to restaurants
        </button>
        <p className="form-error">{error || "Restaurant not found."}</p>
      </main>
    );
  }

  if (!restaurant) {
    return <main className="service-page"><p>Loading menu...</p></main>;
  }

  const availableVariants =
    customizing?.variants.filter((option) => option.is_available) ?? [];
  const availableAddons =
    customizing?.addons.filter((option) => option.is_available) ?? [];

  return (
    <main className="service-page">
      <button className="back-button" onClick={() => navigate("/customer/food")}>
        <ArrowLeft size={17} /> All restaurants
      </button>
      <section className="service-hero service-hero--food">
        <div>
          <span className="eyebrow">Restaurant menu</span>
          <h1>{restaurant.name}</h1>
          <p>
            {restaurant.cuisine} • {restaurant.delivery_minutes} min delivery •{" "}
            {restaurant.address}
          </p>
        </div>
        <div className="rating">
          <Star size={16} fill="currentColor" /> {restaurant.rating}
        </div>
      </section>
      <section className="section-heading">
        <div>
          <span className="eyebrow">Freshly prepared</span>
          <h2>Choose your food</h2>
        </div>
        <span>{totalItems} items</span>
      </section>
      <div className="menu-list">
        {allItems.map((item) => {
          const itemQuantity = cart
            .filter((line) => line.item.id === item.id)
            .reduce((sum, line) => sum + line.quantity, 0);
          return (
            <article className="menu-item" key={item.id}>
              <div>
                <span className="menu-category">{item.category_name}</span>
                <h3>{item.name}</h3>
                <p>{item.description}</p>
                <strong>From ₹{item.price}</strong>
                {(item.variants.some((option) => option.is_available) ||
                  item.addons.some((option) => option.is_available)) && (
                  <small className="customization-hint">
                    Customizable · choose a size or extras
                  </small>
                )}
              </div>
              <div className="menu-action">
                {itemQuantity > 0 && (
                  <div className="quantity-control">
                    <button
                      aria-label={`Remove one ${item.name}`}
                      onClick={() => changeQuantity(item.id, -1)}
                    >
                      <Minus size={15} />
                    </button>
                    <b>{itemQuantity}</b>
                    <button
                      aria-label={`Customize and add another ${item.name}`}
                      onClick={() => openCustomizer(item)}
                    >
                      <Plus size={15} />
                    </button>
                  </div>
                )}
                {itemQuantity === 0 && (
                  <button
                    className="secondary-button"
                    onClick={() => openCustomizer(item)}
                  >
                    Add <Plus size={15} />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {customizing && (
        <div
          className="food-customizer-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setCustomizing(null);
          }}
        >
          <section
            className="food-customizer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="food-customizer-title"
          >
            <header>
              <div>
                <span className="eyebrow">Customize your item</span>
                <h2 id="food-customizer-title">{customizing.name}</h2>
                <p>{customizing.description}</p>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Close customization"
                onClick={() => setCustomizing(null)}
              >
                <X size={19} />
              </button>
            </header>
            {availableVariants.length > 0 && (
              <fieldset className="food-customizer-options">
                <legend>Choose a size <span>Required</span></legend>
                {availableVariants.map((variant) => (
                  <label key={variant.id}>
                    <input
                      type="radio"
                      name="food-variant"
                      checked={variantId === variant.id}
                      onChange={() => setVariantId(variant.id)}
                    />
                    <span>{variant.name}</span>
                    <strong>
                      ₹{(Number(customizing.price) + Number(variant.price_delta)).toFixed(2)}
                    </strong>
                  </label>
                ))}
              </fieldset>
            )}
            {availableAddons.length > 0 && (
              <fieldset className="food-customizer-options">
                <legend>Add extras <span>Optional</span></legend>
                {availableAddons.map((addon) => (
                  <label key={addon.id}>
                    <input
                      type="checkbox"
                      checked={addonIds.includes(addon.id)}
                      onChange={() =>
                        setAddonIds((current) =>
                          current.includes(addon.id)
                            ? current.filter((id) => id !== addon.id)
                            : [...current, addon.id],
                        )
                      }
                    />
                    <span>{addon.name}</span>
                    <strong>+₹{addon.price}</strong>
                  </label>
                ))}
              </fieldset>
            )}
            {availableVariants.length === 0 && availableAddons.length === 0 && (
              <p>This item has no size or extra options.</p>
            )}
            {error && <p className="form-error" role="alert">{error}</p>}
            <footer>
              <span>
                Item total <strong>₹{getPrice(customizing, variantId, addonIds).toFixed(2)}</strong>
              </span>
              <button className="primary-button" onClick={addCustomizedItem}>
                <Check size={16} /> Add to order
              </button>
            </footer>
          </section>
        </div>
      )}

      {totalItems > 0 && (
        <div className="sticky-cart">
          <span><ShoppingBag size={18} /> {totalItems} items • ₹{total.toFixed(2)}</span>
          <button
            className="primary-button"
            onClick={() =>
              navigate(`/customer/food/${restaurantId}/checkout`, {
                state: { cart, total, restaurantName: restaurant.name },
              })
            }
          >
            Continue <ChevronRight size={17} />
          </button>
        </div>
      )}
    </main>
  );
}
