import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Method = "STRIPE" | "YOOMONEY" | "BANK_TRANSFER";

export function PaymentAdminPage() {
  const qc = useQueryClient();
  const [method, setMethod] = useState<Method>("STRIPE");
  const [pct, setPct] = useState("0");
  const [fixed, setFixed] = useState("0");
  const [bankJson, setBankJson] = useState("");

  const configs = useQuery({
    queryKey: ["admin", "payment-config"],
    queryFn: async () => {
      const { data } = await api.get("/admin/payment-method-config");
      return (data as { configs: { method: string; percentageFee: string; fixedFee: string }[] })
        .configs;
    },
  });

  const pending = useQuery({
    queryKey: ["admin", "pending-bank"],
    queryFn: async () => {
      const { data } = await api.get("/admin/pending-bank-transfers");
      return (data as { orders: { id: string; totalAmount: string; payments: { id: string }[] }[] })
        .orders;
    },
  });

  const saveFee = useMutation({
    mutationFn: async () => {
      await api.put("/admin/payment-method-config", {
        method,
        percentageFee: parseFloat(pct),
        fixedFee: parseFloat(fixed),
      });
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["admin", "payment-config"] }),
  });

  const saveBank = useMutation({
    mutationFn: async () => {
      let parsed: Record<string, unknown> | null = null;
      if (bankJson.trim()) {
        parsed = JSON.parse(bankJson) as Record<string, unknown>;
      }
      await api.patch("/admin/tenant-bank-instructions", {
        bankTransferInstructions: parsed,
      });
    },
  });

  const confirmBank = useMutation({
    mutationFn: async (paymentId: string) => {
      await api.post(`/admin/payments/${paymentId}/confirm-bank`);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["admin", "pending-bank"] });
    },
  });

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900">Payments</h1>
        <p className="text-sm text-slate-500 mt-1">Configure fees and bank transfer instructions.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium normal-case text-slate-700">
            Fee per payment method
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 max-w-md">
          <div className="flex gap-2 flex-wrap">
            <select
              className="rounded border border-slate-200 px-2 py-1 text-sm"
              value={method}
              onChange={(e) => setMethod(e.target.value as Method)}
            >
              <option value="STRIPE">Stripe</option>
              <option value="YOOMONEY">YooMoney</option>
              <option value="BANK_TRANSFER">Bank transfer</option>
            </select>
            <input
              className="rounded border border-slate-200 px-2 py-1 text-sm w-20"
              placeholder="%"
              value={pct}
              onChange={(e) => setPct(e.target.value)}
            />
            <input
              className="rounded border border-slate-200 px-2 py-1 text-sm w-24"
              placeholder="Fixed"
              value={fixed}
              onChange={(e) => setFixed(e.target.value)}
            />
            <Button type="button" size="sm" onClick={() => saveFee.mutate()}>
              Save
            </Button>
          </div>
          <ul className="text-xs text-slate-500 space-y-1">
            {(configs.data ?? []).map((c) => (
              <li key={c.method}>
                {c.method}: {c.percentageFee}% + {c.fixedFee} fixed
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium normal-case text-slate-700">
            Bank transfer instructions (JSON)
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <textarea
            className="w-full min-h-[120px] rounded border border-slate-200 p-2 text-sm font-mono"
            placeholder='{"iban":"…","beneficiary":"…","bank":"…"}'
            value={bankJson}
            onChange={(e) => setBankJson(e.target.value)}
          />
          <Button type="button" size="sm" onClick={() => saveBank.mutate()}>
            Save bank details
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium normal-case text-slate-700">
            Pending bank transfers
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-2">
            {(pending.data ?? []).map((o) => {
              const pid = o.payments[0]?.id;
              return (
                <li
                  key={o.id}
                  className="flex justify-between items-center text-sm border-b border-slate-100 pb-2"
                >
                  <span>
                    Order {o.id.slice(0, 8)}… — {o.totalAmount}
                  </span>
                  {pid && (
                    <Button type="button" size="sm" onClick={() => confirmBank.mutate(pid)}>
                      Mark paid
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
          {(pending.data ?? []).length === 0 && (
            <p className="text-sm text-slate-500">No pending bank transfers</p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
