import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";

export function CustomersPage() {
  const { data, isLoading } = useQuery({
    queryKey: ["customers"],
    queryFn: async () => {
      const { data: res } = await api.get("/customers");
      return (res as { customers: { id: string; phone: string | null; user: { email: string } }[] })
        .customers;
    },
  });

  if (isLoading) return <p className="text-slate-500">Loading…</p>;

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold text-slate-900">Customers</h1>
      <table className="mt-6 w-full text-sm">
        <thead>
          <tr className="text-left text-slate-500 border-b border-slate-200">
            <th className="pb-2">Email</th>
            <th className="pb-2">Phone</th>
          </tr>
        </thead>
        <tbody>
          {(data ?? []).map((c) => (
            <tr key={c.id} className="border-b border-slate-100">
              <td className="py-2">{c.user.email}</td>
              <td>{c.phone ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
