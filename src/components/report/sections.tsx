import type { ReactNode } from "react";
import { LineChart } from "@/components/report/LineChart";
import { foodMarkers } from "@/domain/report/newFoods";
import { dateLabel, type IsoRange } from "@/domain/report/range";
import { capList, type Count, type ReportData } from "@/domain/report/report";
import { dayKey } from "@/domain/time";
import { LIMP_LABELS, limbLabel } from "@/record-types/joint";
import { getRecordType } from "@/record-types/registry";
import { bodyPartLabel, symptomLabel } from "@/record-types/skinCodes";

export const NO_RECORDS = "期間內沒有紀錄";
export const FOOD_SKIN_NOTE = "僅為時間點比對,非因果判定";

export interface SectionView {
  key: string;
  title: string;
  /** One line for the section header; only meaningful when hasData. */
  summary?: string;
  hasData: boolean;
  /** null when there is no data. */
  body: ReactNode;
}

function Line({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p>
      <span className="text-muted-foreground">{label}</span> {children}
    </p>
  );
}

function More({ count }: { count: number }) {
  return count > 0 ? <p className="text-muted-foreground">另有 {count} 項</p> : null;
}

function counts<K extends string | number>(items: Count<K>[], label: (key: K) => string): string {
  return items.map((c) => `${label(c.key)} ${c.count} 次`).join("、");
}

const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

export function reportSections(data: ReportData, range: IsoRange): SectionView[] {
  const d = (at: string) => dateLabel(at, range);
  const span = (from: string, to: string) => (d(from) === d(to) ? d(from) : `${d(from)}–${d(to)}`);
  const dayList = (days: string[]) => {
    const c = capList(days);
    return c.items.map(d).join("、") + (c.more > 0 ? `,另有 ${c.more} 天` : "");
  };
  const { weight, skin, condition, excretion, joint, food, medication, preventive, vet } = data;

  const weightBody = () => {
    const first = weight.points[0];
    const last = weight.points[weight.points.length - 1];
    if (weight.points.length === 1) return <Line label="紀錄">{`${d(first.at)} ${first.value} kg`}</Line>;
    const values = weight.points.map((p) => p.value);
    return (
      <>
        <Line label="期間">{`${d(first.at)} ${first.value} kg → ${d(last.at)} ${last.value} kg`}</Line>
        <Line label="變化">{`${signed(weight.deltaKg ?? 0)} kg(${signed(weight.deltaPct ?? 0)}%)`}</Line>
        <LineChart points={weight.points} range={range} ariaLabel={`體重趨勢,${Math.min(...values)} 到 ${Math.max(...values)} 公斤`} className="text-cat-health" />
      </>
    );
  };

  const skinBody = () => {
    const { markers, numbered } = foodMarkers(skin.newFoods);
    const listed = capList(numbered);
    return (
      <>
        <Line label="紀錄">{`${skin.count} 筆,平均 ${skin.avg},最高 ${skin.max}`}</Line>
        {skin.daily.length >= 2 && (
          <LineChart points={skin.daily} range={range} bounds={{ min: 0, max: 10 }} markers={markers} ariaLabel={`搔癢趨勢,最高 ${skin.max}`} className="text-cat-medical" />
        )}
        {numbered.length > 0 && (
          <>
            <ul aria-label="新食物" className="space-y-1">
              {listed.items.map((f) => (
                <li key={f.name}>{`${f.no}. ${d(f.date)} 第一次吃:${f.name}`}</li>
              ))}
            </ul>
            <More count={listed.more} />
            <p className="text-xs text-muted-foreground">{FOOD_SKIN_NOTE}</p>
          </>
        )}
        {skin.parts.length > 0 && <Line label="常見部位">{counts(skin.parts, bodyPartLabel)}</Line>}
        {skin.symptoms.length > 0 && <Line label="常見症狀">{counts(skin.symptoms, symptomLabel)}</Line>}
      </>
    );
  };

  const conditionBody = () => {
    const others = capList(condition.others);
    return (
      <>
        <Line label="紀錄">{`${condition.count} 筆`}</Line>
        <Line label="食慾差">{`${condition.poorAppetiteDays} 天`}</Line>
        <Line label="精神差">{`${condition.lowEnergyDays} 天`}</Line>
        <Line label="嘔吐">{`${condition.vomitTotal} 次${condition.vomitDays.length > 0 ? `(${dayList(condition.vomitDays)})` : ""}`}</Line>
        {others.items.length > 0 && (
          <ul aria-label="其他症狀" className="space-y-1">
            {others.items.map((o) => (
              <li key={o.at}>{`${d(o.at)} ${o.text}`}</li>
            ))}
          </ul>
        )}
        <More count={others.more} />
      </>
    );
  };

  const excretionBody = () => (
    <>
      {excretion.poopCount > 0 && (
        <>
          <Line label="排便">{`${excretion.poopCount} 筆,異常 ${excretion.abnormalCount} 次${excretion.abnormalDays.length > 0 ? `(${dayList(excretion.abnormalDays)})` : ""}`}</Line>
          <Line label="軟硬度">{counts(excretion.consistency, (k) => `${k} 級`)}</Line>
        </>
      )}
      {excretion.peeCount > 0 && <Line label="排尿">{`${excretion.peeCount} 筆,偏多 ${excretion.peeMore} 次,偏少 ${excretion.peeLess} 次`}</Line>}
    </>
  );

  const limpLabel = (score: number) => LIMP_LABELS[score] ?? String(score);
  const jointBody = () => (
    <>
      <Line label="紀錄">{`${joint.count} 筆,最高 ${limpLabel(joint.maxScore)}`}</Line>
      <Line label="跛行程度">{counts(joint.scores, limpLabel)}</Line>
      {joint.limbs.length > 0 && <Line label="受影響的腳">{counts(joint.limbs, limbLabel)}</Line>}
    </>
  );

  const foodBody = () => {
    const listed = capList(food.foods);
    return (
      <>
        <ul aria-label="食物清單" className="space-y-1">
          {listed.items.map((f) => (
            <li key={f.name}>
              {f.name}
              {f.isNew && <span className="ml-1 rounded-pill bg-primary-soft px-2 text-xs font-semibold text-primary-foreground">新</span>}
              {` · ${f.count} 次 · ${span(f.firstAt, f.lastAt)}`}
            </li>
          ))}
        </ul>
        <More count={listed.more} />
      </>
    );
  };

  const medicationBody = () => {
    const listed = capList(medication.meds);
    return (
      <>
        <ul aria-label="用藥清單" className="space-y-1">
          {listed.items.map((m) => {
            const last = [m.lastDose !== undefined ? `${m.lastDose}${m.lastUnit ?? ""}` : "", m.lastRoute ?? ""].filter(Boolean).join(" ");
            return <li key={m.name}>{`${m.name} · ${m.count} 次 · ${span(m.firstAt, m.lastAt)}${last ? ` · 最後一次 ${last}` : ""}`}</li>;
          })}
        </ul>
        <More count={listed.more} />
      </>
    );
  };

  const preventiveBody = () => (
    <>
      {preventive.rows.map((r) => (
        <Line key={r.type} label={getRecordType(r.type)?.label ?? r.type}>
          {`${r.latestAt ? `最近一次 ${dayKey(r.latestAt).replaceAll("-", "/")}${r.latestProduct ? ` ${r.latestProduct}` : ""}` : "沒有紀錄"},期間內 ${r.countInRange} 次`}
        </Line>
      ))}
    </>
  );

  const vetBody = () => {
    const listed = capList(vet.visits);
    return (
      <>
        <ul aria-label="看診清單" className="space-y-2">
          {listed.items.map((v) => (
            <li key={v.at}>
              <p>{`${d(v.at)} ${v.clinic}`}</p>
              <p className="text-muted-foreground">{`原因:${v.reason}${v.diagnosis ? `;診斷:${v.diagnosis}` : ""}`}</p>
            </li>
          ))}
        </ul>
        <More count={listed.more} />
      </>
    );
  };

  const view = (key: string, title: string, hasData: boolean, summary: () => string | undefined, body: () => ReactNode): SectionView => ({
    key,
    title,
    hasData,
    summary: hasData ? summary() : undefined,
    body: hasData ? body() : null,
  });

  return [
    view("weight", "體重", weight.hasData, () => `${weight.points[weight.points.length - 1].value} kg`, weightBody),
    view("skin", "皮膚", skin.hasData, () => `平均搔癢 ${skin.avg}`, skinBody),
    view("condition", "精神食慾", condition.hasData, () => (condition.vomitTotal > 0 ? `嘔吐 ${condition.vomitTotal} 次` : `${condition.count} 筆`), conditionBody),
    view("excretion", "排便排尿", excretion.hasData, () => (excretion.abnormalCount > 0 ? `排便異常 ${excretion.abnormalCount} 次` : `${excretion.poopCount + excretion.peeCount} 筆`), excretionBody),
    view("joint", "關節", joint.hasData, () => `最高跛行 ${joint.maxScore}`, jointBody),
    view("food", "食物", food.hasData, () => `${food.foods.length} 種食物`, foodBody),
    view("medication", "用藥", medication.hasData, () => `${medication.meds.length} 種藥`, medicationBody),
    view("preventive", "驅蟲與疫苗", preventive.hasData, () => undefined, preventiveBody),
    view("vet", "看診", vet.hasData, () => `${vet.visits.length} 次`, vetBody),
  ];
}
