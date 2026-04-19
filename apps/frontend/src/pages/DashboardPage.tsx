import { useQuery, useQueryClient } from "@tanstack/react-query";
import { format } from "date-fns";
import { api } from "../api/client";
import { useEffect } from "react";
import { io, Socket } from "socket.io-client";
import { useAuthStore } from "../stores/auth";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export function DashboardPage() {
  const token = useAuthStore((s) => s.accessToken);
  const qc = useQueryClient();
  const today = format(new Date(), "yyyy-MM-dd");

  const daily = useQuery({
    queryKey: ["reports", "daily", today],
    queryFn: async () => {
      const { data } = await api.get("/reports/daily", { params: { date: today } });
      return data as {
        revenue: string;
        orderCount: number;
        appointmentCount: number;
      };
    },
  });

  const chartData = [
    {
      label: "Revenue",
      value: Number.parseFloat(daily.data?.revenue ?? "0") || 0,
    },
    {
      label: "Orders × 10",
      value: (daily.data?.orderCount ?? 0) * 10,
    },
    {
      label: "Appts × 10",
      value: (daily.data?.appointmentCount ?? 0) * 10,
    },
  ];

  useEffect(() => {
    if (!token) return;
    const socket: Socket = io({
      path: "/socket.io",
      auth: { token },
      transports: ["websocket"],
    });
    socket.on("dashboard:stats", () => {
      void daily.refetch();
    });
    return () => {
      socket.disconnect();
    };
  }, [token, daily]);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-slate-900">Dashboard</h1>
          <p className="text-slate-500 text-sm mt-1">{format(new Date(), "EEEE, MMMM d")}</p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void qc.invalidateQueries({ queryKey: ["reports", "daily", today] })}
        >
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6">
        <Card>
          <CardHeader>
            <CardTitle>Revenue today</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-slate-900">
              {daily.isLoading ? "…" : (daily.data?.revenue ?? "—")}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Orders</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-slate-900">
              {daily.isLoading ? "…" : (daily.data?.orderCount ?? "—")}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Appointments</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-slate-900">
              {daily.isLoading ? "…" : (daily.data?.appointmentCount ?? "—")}
            </p>
          </CardContent>
        </Card>
      </div>

      <Card className="mt-8 h-72">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium normal-case tracking-normal text-slate-700">
            Activity snapshot
          </CardTitle>
        </CardHeader>
        <CardContent className="h-56">
          {daily.isLoading ? (
            <div className="h-full flex items-center justify-center text-slate-400 text-sm">
              Loading chart…
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#64748b" />
                <YAxis tick={{ fontSize: 11 }} stroke="#64748b" />
                <Tooltip
                  contentStyle={{ borderRadius: 8, border: "1px solid #e2e8f0" }}
                  formatter={(v: number) => [v, ""]}
                />
                <Bar dataKey="value" fill="#c2785c" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
