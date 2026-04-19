import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { useAuthStore } from "../stores/auth";

export function ProductsPage() {
  const role = useAuthStore((s) => s.role);
  const qc = useQueryClient();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [stock, setStock] = useState("0");

  const q = useQuery({
    queryKey: ["products"],
    queryFn: async () => {
      const { data } = await api.get("/products");
      return (data as { products: { id: string; name: string; price: string; stock: number }[] })
        .products;
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      const { data } = await api.post("/products", {
        name,
        price: parseFloat(price),
        stock: parseInt(stock, 10),
      });
      return data;
    },
    onSuccess: () => {
      setName("");
      setPrice("");
      setStock("0");
      void qc.invalidateQueries({ queryKey: ["products"] });
    },
  });

  const canEdit = role === "ADMIN" || role === "STAFF";

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold text-slate-900">Products</h1>
      {canEdit && (
        <form
          className="mt-4 flex flex-wrap gap-2 items-end"
          onSubmit={(e) => {
            e.preventDefault();
            create.mutate();
          }}
        >
          <div>
            <label className="block text-xs text-slate-500 mb-1">Name</label>
            <input
              className="rounded border border-slate-200 px-2 py-1 text-sm"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Price</label>
            <input
              type="number"
              step="0.01"
              className="rounded border border-slate-200 px-2 py-1 text-sm w-24"
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              required
            />
          </div>
          <div>
            <label className="block text-xs text-slate-500 mb-1">Stock</label>
            <input
              type="number"
              className="rounded border border-slate-200 px-2 py-1 text-sm w-20"
              value={stock}
              onChange={(e) => setStock(e.target.value)}
              required
            />
          </div>
          <button
            type="submit"
            className="px-3 py-1.5 rounded-lg bg-salon-600 text-white text-sm"
            disabled={create.isPending}
          >
            Add
          </button>
        </form>
      )}
      <table className="mt-6 w-full text-sm">
        <thead>
          <tr className="text-left text-slate-500 border-b border-slate-200">
            <th className="pb-2">Name</th>
            <th className="pb-2">Price</th>
            <th className="pb-2">Stock</th>
          </tr>
        </thead>
        <tbody>
          {(q.data ?? []).map((p) => (
            <tr key={p.id} className="border-b border-slate-100">
              <td className="py-2">{p.name}</td>
              <td>${p.price}</td>
              <td>{p.stock}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
