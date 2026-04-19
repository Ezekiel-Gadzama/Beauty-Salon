import { useMutation, useQuery } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { publicApi } from "../../api/client";

export function PublicBookingPage() {
  const { salonSlug = "" } = useParams();
  const [serviceId, setServiceId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [email, setEmail] = useState("");
  const [startTime, setStartTime] = useState<string | null>(null);

  const servicesQ = useQuery({
    queryKey: ["public-services", salonSlug],
    queryFn: async () => {
      const { data } = await publicApi.get<{
        services: { id: string; name: string }[];
      }>(`/public/${encodeURIComponent(salonSlug)}/services`);
      return data;
    },
    enabled: !!salonSlug,
  });

  const staffQ = useQuery({
    queryKey: ["public-staff", salonSlug],
    queryFn: async () => {
      const { data } = await publicApi.get<{ staff: { id: string; email: string }[] }>(
        `/public/${encodeURIComponent(salonSlug)}/staff`
      );
      return data;
    },
    enabled: !!salonSlug,
  });

  const availabilityQ = useQuery({
    queryKey: ["public-availability", salonSlug, staffId, serviceId, date],
    queryFn: async () => {
      const { data } = await publicApi.get<{ slots: string[] }>(
        `/public/${encodeURIComponent(salonSlug)}/availability`,
        {
          params: { staffId, serviceId, date },
        }
      );
      return data;
    },
    enabled: !!salonSlug && !!staffId && !!serviceId && !!date,
  });

  const book = useMutation({
    mutationFn: async () => {
      if (!startTime || !serviceId || !staffId) throw new Error("missing fields");
      const { data } = await publicApi.post(`/public/${encodeURIComponent(salonSlug)}/bookings`, {
        email,
        staffId,
        serviceId,
        startTime,
      });
      return data;
    },
  });

  const slots = availabilityQ.data?.slots ?? [];

  const canSubmit = useMemo(
    () => email.includes("@") && serviceId && staffId && startTime,
    [email, serviceId, staffId, startTime]
  );

  return (
    <div className="max-w-lg mx-auto p-6 space-y-4">
      <Helmet>
        <title>Book — {salonSlug}</title>
      </Helmet>
      <Link className="text-sm underline" to={`/salon/${salonSlug}`}>
        ← Back
      </Link>
      <h1 className="text-xl font-semibold">Book an appointment</h1>

      <label className="block space-y-1">
        <span className="text-sm">Email</span>
        <input
          className="border rounded px-2 py-1 w-full"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          type="email"
          autoComplete="email"
        />
      </label>

      <label className="block space-y-1">
        <span className="text-sm">Service</span>
        <select
          className="border rounded px-2 py-1 w-full"
          value={serviceId}
          onChange={(e) => setServiceId(e.target.value)}
        >
          <option value="">Select…</option>
          {servicesQ.data?.services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-sm">Staff</span>
        <select
          className="border rounded px-2 py-1 w-full"
          value={staffId}
          onChange={(e) => setStaffId(e.target.value)}
        >
          <option value="">Select…</option>
          {staffQ.data?.staff.map((s) => (
            <option key={s.id} value={s.id}>
              {s.email}
            </option>
          ))}
        </select>
      </label>

      <label className="block space-y-1">
        <span className="text-sm">Date (UTC)</span>
        <input
          className="border rounded px-2 py-1 w-full"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
        />
      </label>

      <div className="space-y-1">
        <span className="text-sm">Available slots</span>
        {availabilityQ.isLoading && <p className="text-sm text-muted-foreground">Loading slots…</p>}
        <div className="flex flex-wrap gap-2">
          {slots.map((iso) => (
            <button
              type="button"
              key={iso}
              className={`text-xs border rounded px-2 py-1 ${startTime === iso ? "bg-black text-white" : ""}`}
              onClick={() => setStartTime(iso)}
            >
              {iso.slice(11, 16)} UTC
            </button>
          ))}
        </div>
      </div>

      <button
        type="button"
        className="border rounded px-3 py-2 disabled:opacity-50"
        disabled={!canSubmit || book.isPending}
        onClick={() => book.mutate()}
      >
        {book.isPending ? "Booking…" : "Confirm booking"}
      </button>

      {book.isSuccess && (
        <p className="text-green-700 text-sm">Booked! Reference: {(book.data as { id: string }).id}</p>
      )}
      {book.isError && <p className="text-red-600 text-sm">Could not book. Try another slot.</p>}
    </div>
  );
}
