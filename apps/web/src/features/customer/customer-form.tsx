"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { selectStyle } from "../catalog/data";
import { Panel } from "./panel";
import {
  FILER_LABEL,
  TYPE_LABEL,
  type Customer,
  type CustomerType,
  type SaveValues,
} from "./types";

export function CustomerForm({
  editing,
  busy,
  error,
  onClose,
  onSave,
}: {
  editing: Customer | null;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSave: (values: SaveValues) => void;
}) {
  const [type, setType] = useState<CustomerType>(editing?.customerType ?? "RETAIL");
  const [filer, setFiler] = useState(editing?.filerStatus ?? "UNREGISTERED");
  const [licence, setLicence] = useState(editing?.licenseNo ?? "");
  const [expiry, setExpiry] = useState(editing?.licenseExpiry ?? "");
  const [problem, setProblem] = useState("");

  function submit(data: FormData) {
    const name = String(data.get("name") ?? "").trim();
    const creditLimit = String(data.get("creditLimit") ?? "").trim();
    const creditDays = String(data.get("creditDays") ?? "").trim();
    const licenceNo = String(data.get("licenseNo") ?? "").trim();
    const licenseExpiry = String(data.get("licenseExpiry") ?? "").trim();
    if (!name) return setProblem("Enter the customer name");
    if (!!licenceNo !== !!licenseExpiry)
      return setProblem("Enter both the drug licence number and its expiry date");
    if (creditLimit && !/^\d{1,10}(\.\d{1,2})?$/.test(creditLimit))
      return setProblem("Credit limit must be rupees with up to two decimals");
    if (creditDays && !/^\d{1,4}$/.test(creditDays))
      return setProblem("Credit days must be a whole number");
    setProblem("");
    onSave({
      name,
      customerType: type,
      phone: String(data.get("phone") ?? "").trim(),
      ntn: String(data.get("ntn") ?? "").trim(),
      strn: String(data.get("strn") ?? "").trim(),
      filerStatus: filer,
      licenseNo: licenceNo,
      licenseExpiry,
      creditLimit,
      creditDays,
    });
  }

  return (
    <Panel
      title={editing ? "Edit customer" : "Add customer"}
      close={onClose}
      busy={busy}
      footer={
        <div className="flex items-center justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="customer-form" disabled={busy}>
            {busy ? "Saving…" : "Save customer"}
          </Button>
        </div>
      }
    >
      <form
        id="customer-form"
        className="space-y-5"
        onSubmit={(event) => {
          event.preventDefault();
          submit(new FormData(event.currentTarget));
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Customer / business name"
            name="name"
            required
            maxLength={120}
            defaultValue={editing?.name}
          />
          <label className="space-y-1.5">
            <span className="block text-small font-semibold text-charcoal-800">Customer type</span>
            <select
              className={selectStyle}
              name="customerType"
              value={type}
              onChange={(event) => setType(event.target.value as CustomerType)}
            >
              {Object.entries(TYPE_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Field label="Phone" name="phone" maxLength={40} defaultValue={editing?.phone} />
          <label className="space-y-1.5">
            <span className="block text-small font-semibold text-charcoal-800">Tax status</span>
            <select
              className={selectStyle}
              name="filerStatus"
              value={filer}
              onChange={(event) => setFiler(event.target.value as SaveValues["filerStatus"])}
            >
              {Object.entries(FILER_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <Field label="NTN" name="ntn" maxLength={40} defaultValue={editing?.ntn} />
          <Field label="STRN" name="strn" maxLength={40} defaultValue={editing?.strn} />
        </div>

        <fieldset className="space-y-4 rounded-lg border border-line-soft p-4">
          <legend className="px-1 text-small font-semibold text-charcoal-800">Drug licence</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Licence number"
              name="licenseNo"
              maxLength={120}
              value={licence}
              onChange={(event) => setLicence(event.target.value)}
              hint="Required for pharmacy, clinic, hospital and distributor sales."
            />
            <Field
              label="Expiry date"
              name="licenseExpiry"
              type="date"
              value={expiry}
              onChange={(event) => setExpiry(event.target.value)}
            />
          </div>
        </fieldset>

        <fieldset className="space-y-4 rounded-lg border border-line-soft p-4">
          <legend className="px-1 text-small font-semibold text-charcoal-800">
            Credit control
          </legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label="Credit limit (Rs)"
              name="creditLimit"
              inputMode="decimal"
              placeholder="Leave blank for no limit"
              pattern="\d{1,10}(\.\d{1,2})?"
              defaultValue={
                editing?.creditLimitPaisa == null ? "" : (editing.creditLimitPaisa / 100).toFixed(2)
              }
            />
            <Field
              label="Credit days"
              name="creditDays"
              type="number"
              min={0}
              max={3650}
              placeholder="e.g. 30"
              defaultValue={editing?.creditDays ?? ""}
            />
          </div>
        </fieldset>

        {(problem || error) && (
          <p role="alert" className="text-small font-medium text-danger-500">
            {problem || error}
          </p>
        )}
      </form>
    </Panel>
  );
}
