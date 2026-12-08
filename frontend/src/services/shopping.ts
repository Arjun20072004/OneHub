import { getCatalogItems } from "./orders";

export interface ShoppingProduct {
  id: number;
  name: string;
  category: string;
  price: string;
  provider_name: string;
}

export async function searchShoppingProducts(
  query: string,
): Promise<ShoppingProduct[]> {
  const items = await getCatalogItems("product", query);
  return items.map(({ id, name, category, price, provider_name }) => ({
    id,
    name,
    category,
    price,
    provider_name,
  }));
}
