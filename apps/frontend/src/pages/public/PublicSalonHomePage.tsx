import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { Helmet } from "react-helmet-async";
import { publicApi } from "../../api/client";

type Meta = { title: string; description: string; name: string; slug: string };

export function PublicSalonHomePage() {
  const { salonSlug = "" } = useParams();
  const { data, isLoading, error } = useQuery({
    queryKey: ["public-meta", salonSlug],
    queryFn: async () => {
      const { data: m } = await publicApi.get<Meta>(`/public/${encodeURIComponent(salonSlug)}/meta`);
      return m;
    },
    enabled: !!salonSlug,
  });

  if (error) {
    return <p className="p-6 text-red-600">Salon not found.</p>;
  }

  return (
    <div className="max-w-lg mx-auto p-6 space-y-4">
      {data && (
        <Helmet>
          <title>{data.title}</title>
          <meta name="description" content={data.description} />
        </Helmet>
      )}
      <h1 className="text-2xl font-semibold">{isLoading ? "…" : data?.name}</h1>
      <p className="text-muted-foreground">{data?.description}</p>
      <div className="flex gap-3 pt-2">
        <Link className="underline" to={`/salon/${salonSlug}/services`}>
          Services
        </Link>
        <Link className="underline" to={`/salon/${salonSlug}/booking`}>
          Book
        </Link>
      </div>
    </div>
  );
}
