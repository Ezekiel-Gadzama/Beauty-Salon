import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { publicApi } from "../../api/client";

export function PublicServicesPage() {
  const { salonSlug = "" } = useParams();
  const { data, isLoading } = useQuery({
    queryKey: ["public-services", salonSlug],
    queryFn: async () => {
      const { data: res } = await publicApi.get<{
        services: { id: string; name: string; durationMinutes: number; price: string }[];
      }>(`/public/${encodeURIComponent(salonSlug)}/services`);
      return res;
    },
    enabled: !!salonSlug,
  });

  return (
    <div className="max-w-lg mx-auto p-6 space-y-4">
      <Helmet>
        <title>Services — {salonSlug}</title>
      </Helmet>
      <Link className="text-sm underline" to={`/salon/${salonSlug}`}>
        ← Back
      </Link>
      <h1 className="text-xl font-semibold">Services</h1>
      {isLoading && <p>Loading…</p>}
      <ul className="space-y-2">
        {data?.services.map((s) => (
          <li key={s.id} className="border rounded-md p-3 flex justify-between gap-2">
            <span>{s.name}</span>
            <span className="text-muted-foreground">
              {s.durationMinutes} min · {s.price}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
