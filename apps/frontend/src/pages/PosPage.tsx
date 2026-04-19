import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Product = {
  id: string;
  name: string;
  price: string;
  stock: number;
};

export function PosPage() {
  const qc = useQueryClient();
  const [cart, setCart] = useState<{ productId: string; name: string; qty: number; unit: number }[]>(
    []
  );

  const products = useQuery({
    queryKey: ["products"],
    queryFn: async () => {
      const { data } = await api.get("/products");
      return (data as { products: Product[] }).products;
    },
  });

  const checkout = useMutation({
    mutationFn: async () => {
      const { data } = await api.post("/orders", {
        type: "POS",
        customerId: null,
        paymentMethod: "CASH",
        items: cart.map((c) => ({ productId: c.productId, quantity: c.qty })),
      });
      return data;
    },
    onSuccess: () => {
      setCart([]);
      void qc.invalidateQueries({ queryKey: ["products"] });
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
      <h1 className="font-display text-2xl font-semibold text-slate-900">Point of sale</h1>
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
              Cart
            </CardTitle>
          </CardHeader>
          <CardContent>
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
          <div className="mt-4 pt-4 border-t border-slate-100 flex justify-between font-semibold">
            <span>Total</span>
            <span>${total.toFixed(2)}</span>
          </div>
          <Button
            type="button"
            className="mt-4 w-full"
            disabled={cart.length === 0 || checkout.isPending}
            onClick={() => checkout.mutate()}
          >
            {checkout.isPending ? "Processing…" : "Checkout"}
          </Button>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
