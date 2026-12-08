import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { PackagePlus, Pencil, Plus, Trash2 } from "lucide-react";
import {
  createProviderCatalogItem,
  deleteProviderCatalogItem,
  getProviderCatalogItems,
  updateProviderCatalogItem,
  type CatalogItem,
  type CatalogItemInput,
  type CatalogItemType,
} from "../services/orders";
import "./ProviderPages.css";

const blankItem: CatalogItemInput = {
  name: "",
  description: "",
  item_type: "product",
  category: "",
  price: "",
  is_available: true,
};

function getErrorMessage(error: unknown): string {
  const response = error as {
    response?: { data?: { detail?: string; [key: string]: unknown } };
  };
  const data = response.response?.data;
  if (data?.detail) return data.detail;
  if (data) {
    const firstError = Object.values(data).find((value) => typeof value === "string");
    if (typeof firstError === "string") return firstError;
  }
  return "The catalog request failed. Please try again.";
}

export default function ProviderCatalogPage() {
  const [items, setItems] = useState<CatalogItem[]>([]);
  const [draft, setDraft] = useState<CatalogItemInput>(blankItem);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadItems = useCallback(async () => {
    try {
      setItems(await getProviderCatalogItems());
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void getProviderCatalogItems()
      .then((catalog) => {
        if (active) setItems(catalog);
      })
      .catch((requestError: unknown) => {
        if (active) setError(getErrorMessage(requestError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const update = <K extends keyof CatalogItemInput>(
    key: K,
    value: CatalogItemInput[K],
  ) => setDraft((current) => ({ ...current, [key]: value }));

  const resetForm = () => {
    setDraft(blankItem);
    setEditingId(null);
  };

  const edit = (item: CatalogItem) => {
    setDraft({
      name: item.name,
      description: item.description,
      item_type: item.item_type,
      category: item.category,
      price: item.price,
      is_available: item.is_available,
    });
    setEditingId(item.id);
    setMessage("");
  };

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setError("");
    setMessage("");
    try {
      if (editingId === null) {
        await createProviderCatalogItem(draft);
        setMessage("Catalog listing created.");
      } else {
        await updateProviderCatalogItem(editingId, draft);
        setMessage("Catalog listing updated.");
      }
      resetForm();
      await loadItems();
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setSaving(false);
    }
  };

  const remove = async (itemId: number) => {
    setError("");
    setMessage("");
    try {
      await deleteProviderCatalogItem(itemId);
      setItems((current) => current.filter((item) => item.id !== itemId));
      setMessage("Catalog listing deleted.");
      if (editingId === itemId) resetForm();
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    }
  };

  return (
    <main className="provider-page">
      <header className="provider-page__header">
        <div>
          <span className="eyebrow">Provider marketplace</span>
          <h1>Catalog listings</h1>
          <p>Manage products and services customers can discover and order.</p>
        </div>
        <PackagePlus size={32} />
      </header>

      <section className="provider-panel">
        <h2>{editingId === null ? "Add a listing" : "Edit listing"}</h2>
        <form className="provider-form" onSubmit={save}>
          <label>
            Listing type
            <select
              value={draft.item_type}
              onChange={(event) => update("item_type", event.target.value as CatalogItemType)}
            >
              <option value="product">Shopping product</option>
              <option value="service">Service or appointment</option>
              <option value="booking">Travel or experience</option>
            </select>
          </label>
          <label>
            Category
            <input
              value={draft.category}
              onChange={(event) => update("category", event.target.value)}
              placeholder="e.g. electronics, doctor, hotel"
              required
            />
          </label>
          <label>
            Name
            <input
              value={draft.name}
              onChange={(event) => update("name", event.target.value)}
              required
            />
          </label>
          <label>
            Price (INR)
            <input
              type="number"
              min="0.01"
              step="0.01"
              value={draft.price}
              onChange={(event) => update("price", event.target.value)}
              required
            />
          </label>
          <label className="provider-form__wide">
            Description
            <textarea
              rows={3}
              value={draft.description}
              onChange={(event) => update("description", event.target.value)}
            />
          </label>
          <label className="provider-checkbox">
            <input
              type="checkbox"
              checked={draft.is_available}
              onChange={(event) => update("is_available", event.target.checked)}
            />
            Available to customers
          </label>
          <div className="provider-form__actions">
            <button className="primary-button" type="submit" disabled={saving}>
              {editingId === null ? <Plus size={16} /> : <Pencil size={16} />}
              {saving ? "Saving..." : editingId === null ? "Add listing" : "Save changes"}
            </button>
            {editingId !== null && (
              <button className="secondary-button" type="button" onClick={resetForm}>
                Cancel edit
              </button>
            )}
          </div>
        </form>
        {error && <p className="form-error" role="alert">{error}</p>}
        {message && <p role="status">{message}</p>}
      </section>

      <section className="provider-panel">
        <h2>Your listings ({items.length})</h2>
        {loading ? (
          <p>Loading listings...</p>
        ) : items.length === 0 ? (
          <p>No catalog listings yet. Add a listing to make your products or services available.</p>
        ) : (
          <div className="provider-catalog-list">
            {items.map((item) => (
              <article className="provider-catalog-item" key={item.id}>
                <div>
                  <span className="eyebrow">{item.item_type} · {item.category}</span>
                  <h3>{item.name}</h3>
                  <p>{item.description}</p>
                  <strong>₹{item.price}</strong>
                  <small>{item.is_available ? "Available" : "Unavailable"}</small>
                </div>
                <div className="provider-catalog-item__actions">
                  <button className="secondary-button" onClick={() => edit(item)}>
                    <Pencil size={15} /> Edit
                  </button>
                  <button className="secondary-button" onClick={() => void remove(item.id)}>
                    <Trash2 size={15} /> Delete
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
