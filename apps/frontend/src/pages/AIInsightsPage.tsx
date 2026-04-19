import { useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import {
  ResponsiveContainer,
  LineChart,
  Line,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
} from "recharts";
import { api } from "../api/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const WD = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function AIInsightsPage() {
  const q = useQuery({
    queryKey: ["ai", "insights"],
    queryFn: async () => {
      const { data } = await api.get("/ai/insights");
      return data as {
        heat: {
          lookbackDays: number;
          totalAppointments: number;
          heatmap: { weekday: number; hour: number; count: number; intensity: number }[];
        };
        projection: {
          baselineDaily: number;
          series: { date: string; weekday: number; expectedAppointments: number }[];
        };
        pricingSuggestions: {
          serviceId: string;
          name: string;
          currentPrice: string;
          suggestedPrice: string;
          deltaPercent: number;
          reason: string;
        }[];
        revenuePeriods: {
          grossDeltaPercent: number | null;
          current: { grossRevenue: string; settlements: number };
          previous: { grossRevenue: string; settlements: number };
        };
        counterfactual: {
          estimatedGrossUplift: string;
          uptakePercent: number;
          note: string;
        };
        mlForecast: { source: string; baselineDaily: number };
        features: {
          appointmentCount30d: number;
          staffCount: number;
          activeServiceCount: number;
        };
      };
    },
    retry: false,
  });

  if (q.isLoading) {
    return (
      <div className="text-slate-500 text-sm py-12 text-center">Loading AI insights…</div>
    );
  }

  if (q.isError) {
    if (isAxiosError(q.error) && q.error.response?.status === 503) {
      return (
        <div className="max-w-lg">
          <h1 className="font-display text-2xl font-semibold text-slate-900">AI insights</h1>
          <p className="text-slate-600 mt-2">
            This view is turned off on the server. Set{" "}
            <code className="text-sm bg-slate-100 px-1 rounded">AI_INSIGHTS_ENABLED=true</code> in
            the API environment to enable demand, pricing suggestions, and revenue comparisons.
          </p>
        </div>
      );
    }
    return (
      <p className="text-red-600 text-sm">
        {isAxiosError(q.error) ? q.error.message : "Failed to load insights"}
      </p>
    );
  }

  const data = q.data;
  if (!data) return null;

  const weekdayTotals = new Map<number, number>();
  for (const cell of data.heat.heatmap) {
    weekdayTotals.set(cell.weekday, (weekdayTotals.get(cell.weekday) ?? 0) + cell.count);
  }
  const heatBars = WD.map((label, weekday) => ({
    label,
    count: weekdayTotals.get(weekday) ?? 0,
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900">AI insights</h1>
        <p className="text-slate-500 text-sm mt-1">
          Advisory analytics — pricing suggestions are not applied automatically.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Gross vs prior week</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-slate-900">
              {data.revenuePeriods.grossDeltaPercent == null
                ? "—"
                : `${data.revenuePeriods.grossDeltaPercent > 0 ? "+" : ""}${data.revenuePeriods.grossDeltaPercent}%`}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              Current {data.revenuePeriods.current.grossRevenue} · Prev{" "}
              {data.revenuePeriods.previous.grossRevenue}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Illustrative uplift</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-slate-900">
              {data.counterfactual.estimatedGrossUplift}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              If +{data.counterfactual.uptakePercent}% uptake ({data.counterfactual.note})
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Baseline (7d projection)</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-2xl font-semibold text-slate-900">
              {data.projection.baselineDaily}
            </p>
            <p className="text-xs text-slate-500 mt-1">
              ML source: {data.mlForecast.source} · Staff {data.features.staffCount} · Services{" "}
              {data.features.activeServiceCount}
            </p>
          </CardContent>
        </Card>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="h-80">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium normal-case tracking-normal text-slate-700">
              Expected appointments (7 days)
            </CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={data.projection.series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 10 }} stroke="#64748b" />
                <YAxis tick={{ fontSize: 10 }} stroke="#64748b" />
                <Tooltip
                  contentStyle={{ borderRadius: 8, border: "1px solid #e2e8f0" }}
                  formatter={(v: number) => [v, "expected"]}
                />
                <Line
                  type="monotone"
                  dataKey="expectedAppointments"
                  stroke="#0d9488"
                  strokeWidth={2}
                  dot={false}
                />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card className="h-80">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium normal-case tracking-normal text-slate-700">
              Bookings by weekday ({data.heat.lookbackDays}d, n={data.heat.totalAppointments})
            </CardTitle>
          </CardHeader>
          <CardContent className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={heatBars} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="label" tick={{ fontSize: 11 }} stroke="#64748b" />
                <YAxis tick={{ fontSize: 11 }} stroke="#64748b" />
                <Tooltip
                  contentStyle={{ borderRadius: 8, border: "1px solid #e2e8f0" }}
                  formatter={(v: number) => [v, "appointments"]}
                />
                <Bar dataKey="count" fill="#6366f1" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Pricing suggestions (advisory)</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="divide-y divide-slate-100 text-sm">
            {data.pricingSuggestions.slice(0, 8).map((p) => (
              <li key={p.serviceId} className="py-3 flex flex-wrap gap-2 justify-between">
                <span className="font-medium text-slate-800">{p.name}</span>
                <span className="text-slate-600">
                  {p.currentPrice} → <span className="text-slate-900">{p.suggestedPrice}</span>
                  {p.deltaPercent !== 0 ? (
                    <span className="ml-2 text-xs text-amber-700">({p.deltaPercent}%)</span>
                  ) : null}
                </span>
                <p className="w-full text-slate-500 text-xs">{p.reason}</p>
              </li>
            ))}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
