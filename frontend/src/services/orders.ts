import { api } from "./api";
import type { CreateOrderInput, Order } from "../types/order";

export async function createOrder(input: CreateOrderInput): Promise<Order> {
  const response = await api.post<Order>("/orders/", input);
  return response.data;
}

export async function getOrders(): Promise<Order[]> {
  const response = await api.get<Order[]>("/orders/");
  return response.data;
}

export async function getOrder(orderId: number): Promise<Order> {
  const response = await api.get<Order>(`/orders/${orderId}/`);
  return response.data;
}

export async function cancelOrder(orderId: number): Promise<Order> {
  const response = await api.post<Order>(`/orders/${orderId}/cancel/`);
  return response.data;
}

export async function getProviderOrders(): Promise<Order[]> {
  const response = await api.get<Order[]>("/orders/provider/");
  return response.data;
}

export async function updateProviderOrder(orderId: number, action: "accept" | "reject" | "status", status?: string): Promise<Order> {
  const response = await api.post<Order>(`/orders/provider/${orderId}/${action}/`, status ? { status } : {});
  return response.data;
}

export interface PaymentInitialization {
  key_id: string;
  gateway_order_id: string;
  amount: number;
  currency: "INR";
  order_number: string;
}

export async function getPaymentAvailability(): Promise<boolean> {
  const response = await api.get<{ online_available: boolean }>(
    "/orders/payment/availability/",
  );
  return response.data.online_available;
}

export interface RazorpayPaymentResponse {
  razorpay_order_id: string;
  razorpay_payment_id: string;
  razorpay_signature: string;
}

export type CatalogItemType = "product" | "service" | "booking";

export interface CatalogItem {
  id: number;
  provider: number | null;
  provider_name: string;
  name: string;
  description: string;
  item_type: CatalogItemType;
  category: string;
  price: string;
  is_available: boolean;
}

export type CatalogItemInput = Pick<
  CatalogItem,
  "name" | "description" | "item_type" | "category" | "price" | "is_available"
>;

export async function getCatalogItems(
  itemType?: CatalogItemType,
  search?: string,
  category?: string,
): Promise<CatalogItem[]> {
  const response = await api.get<CatalogItem[]>("/orders/catalog/", {
    params: {
      ...(itemType ? { type: itemType } : {}),
      ...(search ? { search } : {}),
      ...(category ? { category } : {}),
    },
  });
  return response.data;
}

export async function getProviderCatalogItems(): Promise<CatalogItem[]> {
  const response = await api.get<CatalogItem[]>("/orders/provider/catalog/");
  return response.data;
}

export async function createProviderCatalogItem(
  input: CatalogItemInput,
): Promise<CatalogItem> {
  const response = await api.post<CatalogItem>(
    "/orders/provider/catalog/",
    input,
  );
  return response.data;
}

export async function updateProviderCatalogItem(
  itemId: number,
  input: CatalogItemInput,
): Promise<CatalogItem> {
  const response = await api.patch<CatalogItem>(
    `/orders/provider/catalog/${itemId}/`,
    input,
  );
  return response.data;
}

export async function deleteProviderCatalogItem(itemId: number): Promise<void> {
  await api.delete(`/orders/provider/catalog/${itemId}/`);
}

export async function initializeOrderPayment(
  orderId: number,
): Promise<PaymentInitialization> {
  const response = await api.post<PaymentInitialization>(
    `/orders/${orderId}/payment/initialize/`,
  );
  return response.data;
}

export async function verifyOrderPayment(
  orderId: number,
  payment: RazorpayPaymentResponse,
): Promise<Order> {
  const response = await api.post<Order>(
    `/orders/${orderId}/payment/verify/`,
    payment,
  );
  return response.data;
}
