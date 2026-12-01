// Una tarjeta por guía publicada (tabla `oracles`: name, specialty, bio, photoUrl, editables en
// /admin/oraculos), cada una con su entrada directa a WhatsApp (/wa?con=<slug>).
// Diseño provisorio: lo define Esteban.
export type PublicOracle = {
  slug: string;
  name: string;
  specialty: string | null;
  bio: string | null;
  photoUrl: string | null;
};

export default function Guias({
  oracles,
  copy,
}: {
  oracles: PublicOracle[];
  copy: { eyebrow: string; titulo: string; cta: string };
}) {
  if (oracles.length === 0) return null;
  return (
    <section id="guias" className="mx-auto max-w-5xl px-4 py-16">
      <p className="text-sm uppercase tracking-widest text-[var(--silente-muted)]">{copy.eyebrow}</p>
      <h2 className="mt-2 text-3xl md:text-4xl">{copy.titulo}</h2>
      <div className="mt-8 grid gap-6 md:grid-cols-2">
        {oracles.map((o) => (
          <article key={o.slug} className="rounded-2xl border border-white/10 p-6">
            {o.photoUrl && <img src={o.photoUrl} alt="" className="mb-4 h-24 w-24 rounded-full object-cover" />}
            <h3 className="text-2xl">{o.name}</h3>
            {o.specialty && <p className="text-sm text-[var(--silente-muted)]">{o.specialty}</p>}
            {o.bio && <p className="mt-3">{o.bio}</p>}
            <a href={`/wa?con=${o.slug}`} className="mt-5 inline-block rounded-full border border-current px-5 py-2">
              {copy.cta} {o.name}
            </a>
          </article>
        ))}
      </div>
    </section>
  );
}
