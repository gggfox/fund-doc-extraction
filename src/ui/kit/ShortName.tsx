import { shortName } from "../../lib/shortName";

export function ShortName({ name }: { name: string }) {
  const short = shortName(name);
  if (short === name) return <>{name}</>;
  return (
    <span className="sname" title={name}>
      <span className="sname-short" aria-hidden="true">{short}</span>
      <span className="sname-full">{name}</span>
    </span>
  );
}
