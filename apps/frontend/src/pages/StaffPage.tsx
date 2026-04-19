import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";

export function StaffPage() {
  const qc = useQueryClient();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [spec, setSpec] = useState("");

  const { data } = useQuery({
    queryKey: ["staff"],
    queryFn: async () => {
      const { data: res } = await api.get("/staff");
      return (res as { staff: { id: string; specialization: string | null; user: { email: string } }[] })
        .staff;
    },
  });

  const create = useMutation({
    mutationFn: async () => {
      await api.post("/staff", {
        email,
        password,
        specialization: spec || undefined,
      });
    },
    onSuccess: () => {
      setEmail("");
      setPassword("");
      setSpec("");
      void qc.invalidateQueries({ queryKey: ["staff"] });
    },
  });

  return (
    <div>
      <h1 className="font-display text-2xl font-semibold text-slate-900">Staff</h1>
      <form
        className="mt-4 flex flex-wrap gap-2 items-end max-w-xl"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <div className="flex-1 min-w-[140px]">
          <label className="block text-xs text-slate-500 mb-1">Email</label>
          <input
            type="email"
            required
            className="w-full rounded border border-slate-200 px-2 py-1 text-sm"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </div>
        <div className="flex-1 min-w-[120px]">
          <label className="block text-xs text-slate-500 mb-1">Password</label>
          <input
            type="password"
            required
            minLength={8}
            className="w-full rounded border border-slate-200 px-2 py-1 text-sm"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div className="flex-1 min-w-[120px]">
          <label className="block text-xs text-slate-500 mb-1">Specialization</label>
          <input
            className="w-full rounded border border-slate-200 px-2 py-1 text-sm"
            value={spec}
            onChange={(e) => setSpec(e.target.value)}
          />
        </div>
        <button
          type="submit"
          className="px-3 py-1.5 rounded-lg bg-salon-600 text-white text-sm"
          disabled={create.isPending}
        >
          Add staff
        </button>
      </form>
      <table className="mt-6 w-full text-sm">
        <thead>
          <tr className="text-left text-slate-500 border-b border-slate-200">
            <th className="pb-2">Email</th>
            <th className="pb-2">Specialization</th>
          </tr>
        </thead>
        <tbody>
          {(data ?? []).map((s) => (
            <tr key={s.id} className="border-b border-slate-100">
              <td className="py-2">{s.user.email}</td>
              <td>{s.specialization ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
