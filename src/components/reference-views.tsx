"use client";


import { useId, useState, type FormEvent, type ReactNode } from "react";
import { Pencil, Plus } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogClose, DialogContent, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { languages, type WorkspaceModel, type Term } from "@/lib/episode";
import { promptLayers } from "@/lib/prompt-layers";

type ViewProps = {
  model: WorkspaceModel;
  update: (fn: (previous: WorkspaceModel) => WorkspaceModel) => void;
  notify: (message: string) => void;
};
const termCell = "px-2 py-3 align-top wrap-anywhere whitespace-pre-wrap compact-terms:min-w-0 compact-terms:p-0";
const termFieldLabel = "mb-1 hidden text-[.75rem] font-medium text-muted-foreground compact-terms:block";

function TermDialog({ model, update, notify, entry, listName }: ViewProps & { entry?: Term; listName: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const title = entry ? "용어 수정" : "용어 추가";

  function saveTerm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const source = form.elements.namedItem("source") as HTMLTextAreaElement;
    const target = form.elements.namedItem("target") as HTMLTextAreaElement;
    const note = form.elements.namedItem("note") as HTMLTextAreaElement;
    const value = { source: source.value.trim(), target: target.value.trim(), note: note.value.trim(), locale: model.locale };
    const duplicate = model.terms.some(term => term.locale === model.locale && term.source === value.source && term.source !== entry?.source);
    if (duplicate || !value.source) source.setCustomValidity(duplicate ? "이미 있는 용어예요." : "원문을 입력해 주세요.");
    if (!value.target) target.setCustomValidity("번역 표기를 입력해 주세요.");
    if (!form.reportValidity()) return;
    update(previous => ({
      ...previous,
      terms: entry
        ? previous.terms.map(term => term.locale === entry.locale && term.source === entry.source ? value : term)
        : [...previous.terms, value],
    }));
    setOpen(false);
    notify(listName + "에 저장했어요.");
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={entry
        ? <Button variant="ghost" size="sm" aria-label={entry.source + " 수정"} />
        : <Button size="sm" />}>
        {entry ? <Pencil data-icon="inline-start" /> : <Plus data-icon="inline-start" />}
        {entry ? "수정" : "용어 추가"}
      </DialogTrigger>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="flex max-h-[calc(100dvh-2rem)] flex-col sm:max-w-lg">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <form id={id} onSubmit={saveTerm} className="-mx-1 min-h-0 overflow-y-auto px-1 py-1">
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={id + "-source"}>원문</FieldLabel>
              <Textarea id={id + "-source"} name="source" rows={2} required className="min-h-12 max-h-40" defaultValue={entry?.source} onChange={e => e.currentTarget.setCustomValidity("")} />
            </Field>
            <Field>
              <FieldLabel htmlFor={id + "-target"}>{languages[model.locale]} 표기</FieldLabel>
              <Textarea id={id + "-target"} name="target" rows={2} required className="min-h-12 max-h-40" lang={model.locale} defaultValue={entry?.target} onChange={e => e.currentTarget.setCustomValidity("")} />
            </Field>
            <Field>
              <FieldLabel htmlFor={id + "-note"}>인물 관계·메모</FieldLabel>
              <Textarea id={id + "-note"} name="note" rows={3} className="max-h-48" defaultValue={entry?.note} />
            </Field>
          </FieldGroup>
        </form>
        <DialogFooter className="shrink-0 flex-row flex-wrap justify-end">
          <DialogClose render={<Button variant="outline" />}>취소</DialogClose>
          <Button type="submit" form={id}>저장</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TermsView({ title, children, ...props }: ViewProps & { title: string; children?: ReactNode }) {
  const { model } = props;
  const records = model.terms.filter(term => term.locale === model.locale);
  return (
    <div className="min-w-0">
      <Card>
        <CardHeader>
          <CardTitle><h2>{title}</h2></CardTitle>
          <CardAction><TermDialog {...props} listName={title} /></CardAction>
        </CardHeader>
        <CardContent className="@container/terms">
          {children}
          {records.length > 0 ? (
            <table role="table" aria-label={title} className="w-full table-fixed border-collapse text-left compact-terms:block">
              <thead role="rowgroup" className="border-y bg-muted text-muted-foreground compact-terms:sr-only">
                <tr role="row">
                  <th scope="col" className="w-[21%] p-2">원문</th>
                  <th scope="col" className="w-[23%] p-2">{languages[model.locale]} 표기</th>
                  <th scope="col" className="p-2">메모</th>
                  <th scope="col" className="w-18"><span className="sr-only">수정</span></th>
                </tr>
              </thead>
              <tbody role="rowgroup" className="compact-terms:block">
                {records.map((term, index) => (
                  <tr role="row" key={index} className="border-b last:border-0 compact-terms:grid compact-terms:grid-cols-[minmax(0,1fr)_auto] compact-terms:gap-3 compact-terms:py-4 compact-terms:first:pt-0 compact-terms:last:pb-0">
                    <th role="rowheader" scope="row" className={termCell + " font-semibold"}>
                      <span aria-hidden="true" className={termFieldLabel}>원문</span>
                      <span>{term.source}</span>
                    </th>
                    <td role="cell" className={termCell + " compact-terms:col-span-full"}>
                      <span aria-hidden="true" className={termFieldLabel}>{languages[model.locale]} 표기</span>
                      <span lang={model.locale}>{term.target}</span>
                    </td>
                    <td role="cell" className={termCell + " text-muted-foreground compact-terms:col-span-full"}>
                      <span aria-hidden="true" className={termFieldLabel}>메모</span>
                      <span>{term.note || "—"}</span>
                    </td>
                    <td role="cell" className="py-3 text-right align-top wrap-anywhere whitespace-pre-wrap compact-terms:col-start-2 compact-terms:row-start-1 compact-terms:min-w-0 compact-terms:p-0"><TermDialog {...props} entry={term} listName={title} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : <p className="text-muted-foreground">이 언어에 저장한 용어가 없어요.</p>}
        </CardContent>
      </Card>
    </div>
  );
}

export function PromptView({ model, update, notify }: ViewProps) {
  const layers = promptLayers(model);
  const saved = layers.map(layer => layer.text);
  const [edits, setEdits] = useState<Record<string, string>>({});
  const draft = layers.map((layer, index) => edits[layer.key] ?? saved[index]);
  const changed = draft.some((text, index) => text.trim() !== saved[index]);

  function savePrompt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    for (const layer of layers) {
      const input = form.elements.namedItem(layer.key) as HTMLTextAreaElement;
      input.setCustomValidity(input.value.trim() ? "" : "지시를 입력해 주세요.");
    }
    if (!form.reportValidity()) return;
    update(previous => {
      const prompts = { ...previous.prompts };
      for (const [index, layer] of layers.entries()) {
        const text = draft[index].trim();
        if (text === layer.defaultText) delete prompts[layer.key];
        else prompts[layer.key] = text;
      }
      return { ...previous, prompts };
    });
    setEdits(previous => {
      const remaining = { ...previous };
      for (const layer of layers) delete remaining[layer.key];
      return remaining;
    });
    notify("번역 지시를 저장했어요.");
  }

  return (
      <Card className="min-w-0">
        <CardHeader>
          <CardTitle><h2>번역 지시</h2></CardTitle>
          <CardAction><span role="status" className="text-sm text-muted-foreground">{changed ? "수정 중" : "저장됨"}</span></CardAction>
        </CardHeader>
        <CardContent>
          <form onSubmit={savePrompt} className="flex flex-col gap-5">
            <FieldGroup>
              {layers.map((layer, i) => <Field key={layer.key}>
                <FieldLabel htmlFor={"prompt-" + layer.key}>{layer.label}</FieldLabel>
                <Textarea id={"prompt-" + layer.key} name={layer.key} rows={3} required className="max-h-64 leading-relaxed" value={draft[i]} onChange={e => {
                  e.currentTarget.setCustomValidity("");
                  const value = e.currentTarget.value;
                  setEdits(current => ({ ...current, [layer.key]: value }));
                }} />
              </Field>)}
            </FieldGroup>
            <details className="border-y py-3">
              <summary className="cursor-pointer font-semibold">합쳐진 지시 보기</summary>
              <div role="region" aria-label="합쳐진 번역 지시" tabIndex={0} className="mt-3 max-h-[min(55dvh,32rem)] overflow-y-auto rounded-sm p-1 leading-relaxed wrap-anywhere whitespace-pre-wrap text-muted-foreground">{draft.map(text => text.trim()).join("\n\n")}</div>
            </details>
            <Button type="submit" disabled={!changed} className="self-end">지시 저장</Button>
          </form>
        </CardContent>
      </Card>
  );
}

