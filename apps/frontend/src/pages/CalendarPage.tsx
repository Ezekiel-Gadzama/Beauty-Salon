import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Calendar, momentLocalizer, type Event } from "react-big-calendar";
import moment from "moment";
import "react-big-calendar/lib/css/react-big-calendar.css";
import { api } from "../api/client";

const localizer = momentLocalizer(moment);

type Appt = {
  id: string;
  startTime: string;
  endTime: string;
  service: { name: string };
  staff: { user: { email: string } };
};

export function CalendarPage() {
  const qc = useQueryClient();
  const { data, isLoading } = useQuery({
    queryKey: ["appointments"],
    queryFn: async () => {
      const { data: res } = await api.get("/appointments");
      return (res as { appointments: Appt[] }).appointments;
    },
  });

  const events: Event[] = useMemo(
    () =>
      (data ?? []).map((a) => ({
        title: `${a.service.name} · ${a.staff.user.email}`,
        start: new Date(a.startTime),
        end: new Date(a.endTime),
        resource: a,
      })),
    [data]
  );

  return (
    <div className="h-[calc(100vh-8rem)]">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h1 className="font-display text-2xl font-semibold text-slate-900">Calendar</h1>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void qc.invalidateQueries({ queryKey: ["appointments"] })}
        >
          Refresh
        </Button>
      </div>
      {isLoading ? (
        <p className="text-slate-500">Loading…</p>
      ) : (
        <div className="h-[600px] bg-white rounded-xl border border-slate-200 p-2 shadow-sm">
          <Calendar
            localizer={localizer}
            events={events}
            startAccessor="start"
            endAccessor="end"
            views={["month", "week", "day", "agenda"]}
            defaultView="week"
          />
        </div>
      )}
    </div>
  );
}
