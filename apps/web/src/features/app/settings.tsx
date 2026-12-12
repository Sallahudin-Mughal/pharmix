"use client";

import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ProfileCard } from "@/components/ui/profile-card";
import { Switch } from "@/components/ui/switch";
import {
  ApiError,
  messageOf,
  featuresApi,
  tenantApi,
  type BusinessType,
  type FeatureKey,
} from "@/lib/api";
import { ROLE_LABEL } from "./staff";
import { useSession } from "./session";

const FEATURE_LABELS: Array<{ key: FeatureKey; label: string; description: string }> = [
  {
    key: "retail.pos",
    label: "Retail counter sales",
    description: "Walk-in POS, receipts and retail pricing.",
  },
  {
    key: "wholesale.invoicing",
    label: "Wholesale invoicing",
    description: "Bulk invoices, dealer credit and trade pricing.",
  },
  {
    key: "prescriptions",
    label: "Prescriptions",
    description: "Capture prescriber details and dispense history.",
  },
  {
    key: "reports.basic",
    label: "Reports",
    description: "Dashboard totals, daily sales and stock summaries.",
  },
];

const BUSINESS_OPTIONS: Array<{ value: BusinessType; label: string; hint: string }> = [
  {
    value: "RETAIL",
    label: "Retail pharmacy",
    hint: "Walk-in counter sales and retail receipts.",
  },
  {
    value: "WHOLESALE",
    label: "Wholesale distribution",
    hint: "Bulk invoices, dealer ledgers and credit.",
  },
  {
    value: "BOTH",
    label: "Retail + wholesale",
    hint: "One stock pool with both counter and trade sales.",
  },
];

const DATE_FORMAT = new Intl.DateTimeFormat("en-PK", {
  day: "2-digit",
  month: "long",
  year: "numeric",
});

export function Settings() {
  const { tenant, user, features, can, refresh, signOut } = useSession();
  const [businessType, setBusinessType] = useState<BusinessType>(tenant?.businessType ?? "RETAIL");
  const [fbrRequired, setFbrRequired] = useState(tenant?.fbrIntegrationRequired ?? false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const canManage = can("settings.manage");
  const [available, setAvailable] = useState<Partial<Record<FeatureKey, boolean>>>({});
  useEffect(() => {
    let active = true;
    featuresApi.list().then(
      (result) => {
        if (active) setAvailable(result.available);
      },
      () => {
        if (active) setError("Could not load available modules.");
      },
    );
    return () => {
      active = false;
    };
  }, [tenant?.id, tenant?.businessType]);

  const dirty =
    businessType !== tenant?.businessType || fbrRequired !== tenant?.fbrIntegrationRequired;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setSaved(false);
    setBusy(true);

    try {
      await tenantApi.updateSettings({ businessType, fbrIntegrationRequired: fbrRequired });
      await refresh();
      setSaved(true);
    } catch (caught) {
      setError(messageOf(caught, "Could not save settings."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-8">
      <header>
        <p className="eyebrow">Business</p>
        <h1 className="mt-2 text-h1 font-extrabold text-charcoal-900">Business settings</h1>
        <p className="mt-2 max-w-xl text-body text-charcoal-600">
          How this pharmacy sells, and whether tax invoices must go through FBR. Changes apply to
          the whole pharmacy.
        </p>
      </header>

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
        <form onSubmit={onSubmit} className="surface p-6">
          <h2 className="text-h3 font-semibold text-charcoal-900">Selling profile</h2>

          {error ? (
            <div
              role="alert"
              className="mt-4 rounded-md border border-danger-50 bg-danger-50 px-3.5 py-3 text-small font-medium text-danger-500"
            >
              {error}
            </div>
          ) : null}

          {saved ? (
            <div
              role="status"
              className="mt-4 rounded-md border border-success-50 bg-success-50 px-3.5 py-3 text-small font-medium text-success-500"
            >
              Settings saved.
            </div>
          ) : null}

          <fieldset className="mt-5 space-y-3">
            <legend className="text-small font-semibold text-charcoal-800">Business type</legend>
            {BUSINESS_OPTIONS.map((option) => {
              const selected = businessType === option.value;
              return (
                <label
                  key={option.value}
                  className={`flex cursor-pointer items-start gap-3 rounded-md border px-4 py-3 transition duration-fast ease-soft ${
                    selected
                      ? "border-cobalt-500 bg-cobalt-50/60"
                      : "border-line-strong bg-white hover:border-charcoal-400"
                  }`}
                >
                  <input
                    type="radio"
                    name="businessType"
                    value={option.value}
                    checked={selected}
                    disabled={!canManage}
                    onChange={() => {
                      setBusinessType(option.value);
                      setSaved(false);
                    }}
                    className="mt-1 size-4 accent-cobalt-500"
                  />
                  <span className="min-w-0">
                    <span className="block text-[15px] font-semibold text-charcoal-900">
                      {option.label}
                    </span>
                    <span className="mt-0.5 block text-small text-charcoal-600">{option.hint}</span>
                  </span>
                </label>
              );
            })}
          </fieldset>

          <div className="mt-6 border-t border-line-soft pt-5">
            <Switch
              label="FBR integration required"
              description="Require a fiscal invoice reference on sales before they can be finalised."
              checked={fbrRequired}
              disabled={!canManage}
              onCheckedChange={(value) => {
                setFbrRequired(value);
                setSaved(false);
              }}
            />

            <div className="mt-6 border-t border-line-soft pt-5">
              <h2 className="text-[15px] font-semibold text-charcoal-900">Modules</h2>
              <p className="mt-1 text-small text-charcoal-600">
                Available modules depend on your saved business type and plan.
              </p>
              <div className="mt-4 space-y-4">
                {FEATURE_LABELS.filter(({ key }) => available[key]).map((feature) => (
                  <Switch
                    key={feature.key}
                    label={feature.label}
                    description={feature.description}
                    checked={features[feature.key]}
                    disabled={!canManage}
                    onCheckedChange={async (enabled) => {
                      setError(null);
                      try {
                        await featuresApi.toggle(feature.key, enabled);
                        await refresh();
                      } catch (caught) {
                        setError(
                          caught instanceof ApiError
                            ? caught.message
                            : "Could not update the module.",
                        );
                      }
                    }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="mt-6 flex items-center justify-end gap-3 border-t border-line-soft pt-5">
            <Button type="submit" disabled={busy || !dirty || !canManage}>
              {busy ? "Saving…" : "Save changes"}
            </Button>
          </div>
        </form>

        <div className="min-w-0 space-y-6 [overflow-wrap:anywhere]">
          <section className="surface p-6">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="eyebrow">Pharmacy identity</p>
                <h2 className="mt-2 text-h3 font-semibold text-charcoal-900">{tenant?.name}</h2>
              </div>
              <Badge tone="cobalt">Tenant</Badge>
            </div>

            <dl className="mt-5 space-y-3 text-small">
              <div className="flex items-center justify-between gap-4">
                <dt className="text-charcoal-500">Pharmacy code</dt>
                <dd className="font-mono font-semibold text-charcoal-800">{tenant?.slug}</dd>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <dt className="text-charcoal-500">Tenant ID</dt>
                <dd className="font-mono text-[12px] text-charcoal-700">{tenant?.id}</dd>
              </div>
              <div className="flex items-center justify-between gap-4">
                <dt className="text-charcoal-500">Created</dt>
                <dd className="text-charcoal-700">
                  {tenant?.createdAt ? DATE_FORMAT.format(new Date(tenant.createdAt)) : "—"}
                </dd>
              </div>
            </dl>

            <p className="mt-4 border-t border-line-soft pt-4 text-[12px] leading-relaxed text-charcoal-500">
              Renaming a pharmacy and changing its code arrive with the admin module. Neither can
              move data across tenants.
            </p>
          </section>

          <section className="space-y-3">
            <ProfileCard
              name={user?.fullName ?? "—"}
              role={user ? (ROLE_LABEL[user.role] ?? user.role) : ""}
              bio={user?.email}
            />
            <Button variant="mist" className="w-full" onClick={() => void signOut()}>
              Sign out of this device
            </Button>
          </section>
        </div>
      </div>
    </div>
  );
}
