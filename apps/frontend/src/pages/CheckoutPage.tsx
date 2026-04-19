import { useState, useEffect } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Product = { id: string; name: string; price: string; stock: number };

function OrderResult({ data }: { data: Record<string, unknown> }) {
  const clientSecret = data.clientSecret as string | null | undefined;
  const yooMoneyUrl = data.yooMoneyUrl as string | null | undefined;
  const bankTransfer = data.bankTransfer as
    | { reference?: string; amount?: string; instructions?: unknown }
    | null
    | undefined;
  return (
    <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-sm space-y-2">
      <p className="font-medium">Order created</p>
      {clientSecret ? (
        <p className="text-xs text-slate-600">
          Use Stripe.js with this client secret to complete payment (integrate Elements in production).
        </p>
      ) : null}
      {yooMoneyUrl ? (
        <a
          href={yooMoneyUrl}
          className="text-salon-700 underline text-sm"
          target="_blank"
          rel="noreferrer"
        >
          Pay with YooMoney
        </a>
      ) : null}
      {bankTransfer ? (
        <div className="text-xs space-y-1">
          <p>
            Reference: <strong>{bankTransfer.reference}</strong>
          </p>
          <p>
            Amount: <strong>{bankTransfer.amount}</strong>
          </p>
          <pre className="whitespace-pre-wrap text-slate-600">
            {JSON.stringify(bankTransfer.instructions, null, 2)}
          </pre>
        </div>
      ) : null}
    </div>
  );
}

type PaymentOptionMethod = "STRIPE" | "YOOMONEY" | "BANK_TRANSFER";

export function CheckoutPage() {
  const qc = useQueryClient();
  const [cart, setCart] = useState<{ productId: string; name: string; qty: number; unit: number }[]>(
    []
  );
  const [method, setMethod] = useState<PaymentOptionMethod>("STRIPE");

  const products = useQuery({
    queryKey: ["products"],
    queryFn: async () => {
      const { data } = await api.get("/products");
      return (data as { products: Product[] }).products;
    },
  });

  const paymentOpts = useQuery({
    queryKey: ["payments", "options"],
    queryFn: async () => {
      const { data } = await api.get("/payments/options");
      return data as {
        allowedMethods: PaymentOptionMethod[];
        defaultMethod: PaymentOptionMethod;
        inferredCountry: string | null;
      };
    },
  });

  useEffect(() => {
    if (paymentOpts.data?.defaultMethod) {
      setMethod(paymentOpts.data.defaultMethod);
    }
  }, [paymentOpts.data?.defaultMethod]);

  const placeOrder = useMutation({
    mutationFn: async () => {
      const { data } = await api.post("/orders", {
        type: "ONLINE",
        customerId: null,
        paymentMethod: method,
        items: cart.map((c) => ({ productId: c.productId, quantity: c.qty })),
      });
      return data as Record<string, unknown>;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["products"] });
      void qc.invalidateQueries({ queryKey: ["orders"] });
    },
  });

  function addProduct(p: Product) {
    const unit = parseFloat(p.price);
    setCart((prev) => {
      const i = prev.findIndex((x) => x.productId === p.id);
      if (i >= 0) {
        const next = [...prev];
        next[i] = { ...next[i], qty: next[i].qty + 1 };
        return next;
      }
      return [...prev, { productId: p.id, name: p.name, qty: 1, unit }];
    });
  }

  const total = cart.reduce((s, c) => s + c.unit * c.qty, 0);

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold text-slate-900">Online checkout</h1>
      <p className="text-sm text-slate-500 mt-1">
        {paymentOpts.data?.inferredCountry
          ? `Detected region: ${paymentOpts.data.inferredCountry}`
          : "Payment method defaults by region; you can override below."}
      </p>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mt-6">
        <div>
          <h2 className="text-sm font-medium text-slate-700 mb-2">Products</h2>
          <div className="grid grid-cols-2 gap-2">
            {(products.data ?? []).map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => addProduct(p)}
                disabled={p.stock <= 0}
                className="text-left rounded-lg border border-slate-200 p-3 hover:bg-slate-50 disabled:opacity-40"
              >
                <p className="font-medium text-slate-900">{p.name}</p>
                <p className="text-xs text-slate-500">${p.price} · stock {p.stock}</p>
              </button>
            ))}
          </div>
        </div>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium normal-case tracking-normal text-slate-700">
              Cart & payment
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label className="block text-xs text-slate-500 mb-1">Payment method</label>
              <select
                className="w-full rounded border border-slate-200 px-2 py-2 text-sm"
                value={method}
                onChange={(e) => setMethod(e.target.value as PaymentOptionMethod)}
              >
                {(paymentOpts.data?.allowedMethods ?? ["STRIPE", "YOOMONEY", "BANK_TRANSFER"]).map(
                  (m) => (
                    <option key={m} value={m}>
                      {m === "STRIPE"
                        ? "Card (Stripe)"
                        : m === "YOOMONEY"
                          ? "YooMoney"
                          : "Bank transfer"}
                    </option>
                  )
                )}
              </select>
            </div>

            {cart.length === 0 ? (
              <p className="text-sm text-slate-500">Add products to cart</p>
            ) : (
              <ul className="space-y-2">
                {cart.map((c) => (
                  <li key={c.productId} className="flex justify-between text-sm">
                    <span>
                      {c.name} × {c.qty}
                    </span>
                    <span>${(c.unit * c.qty).toFixed(2)}</span>
                  </li>
                ))}
              </ul>
            )}
            <div className="pt-2 border-t border-slate-100 flex justify-between font-semibold">
              <span>Subtotal (fees added at order)</span>
              <span>${total.toFixed(2)}</span>
            </div>

            <Button
              type="button"
              className="w-full"
              disabled={cart.length === 0 || placeOrder.isPending}
              onClick={() => placeOrder.mutate()}
            >
              {placeOrder.isPending ? "Placing…" : "Place order"}
            </Button>

            {placeOrder.isSuccess && placeOrder.data && (
              <OrderResult data={placeOrder.data} />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
