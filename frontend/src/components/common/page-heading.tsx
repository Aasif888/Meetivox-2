export function PageHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="mb-8 max-w-2xl">
      <p className="mb-3 text-sm font-semibold uppercase tracking-widest text-indigo-700">Meetivox · Private pilot</p>
      <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">{title}</h1>
      <p className="mt-3 leading-7 text-slate-600">{description}</p>
    </div>
  );
}
