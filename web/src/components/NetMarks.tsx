/** The networks a buyer can pay from besides X Layer (the list itself lives in lib/app/far.ts). */
const NETS = ["eth", "base", "bnb", "arbitrum"];
export function NetMarks() {
  return <>{NETS.map((n) => <img key={n} className={n === "eth" ? "eth" : undefined} src={`/assets/logos/nets/${n}.svg`} alt="" />)}</>;
}
