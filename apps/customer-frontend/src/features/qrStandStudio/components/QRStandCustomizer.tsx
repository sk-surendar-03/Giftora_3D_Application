import React, { useMemo } from 'react';
import type {
  CameraPreset,
  ErrorCorrectionLevel,
  PrintingMode,
  QRType,
  StandDesign,
  TemplateId,
} from '../types/studio';
import { TEMPLATES } from '../data/templates';
import { validateQRConfig } from '../core/qrGenerator';
import { validateCenterLogo } from '../core/qrLogoValidator';
import { evaluatePrintability } from '../core/printability';

interface QRStandCustomizerProps {
  design: StandDesign;
  onChange: (updated: StandDesign) => void;
  cameraPreset: CameraPreset;
  onCameraChange: (preset: CameraPreset) => void;
  wireframe: boolean;
  onWireframeToggle: () => void;
}

export const QRStandCustomizer: React.FC<QRStandCustomizerProps> = ({
  design,
  onChange,
  cameraPreset,
  onCameraChange,
  wireframe,
  onWireframeToggle,
}) => {
  const primaryQr = design.qrCodes[0];

  const qrValidation = useMemo(() => {
    if (!primaryQr) return null;
    return validateQRConfig(primaryQr, design.colors.standColor);
  }, [primaryQr, design.colors.standColor]);

  const logoReport = useMemo(() => {
    if (!primaryQr) return null;
    return validateCenterLogo(primaryQr, design.logo);
  }, [primaryQr, design.logo]);

  const printability = useMemo(() => {
    return evaluatePrintability(design);
  }, [design]);

  const updateQrFields = (patch: Partial<typeof primaryQr.fields>) => {
    if (!primaryQr) return;
    const updatedQr = {
      ...primaryQr,
      fields: { ...primaryQr.fields, ...patch },
    };
    onChange({
      ...design,
      qrCodes: [updatedQr, ...design.qrCodes.slice(1)],
      updatedAt: Date.now(),
    });
  };

  const updateQrConfig = (patch: Partial<typeof primaryQr>) => {
    if (!primaryQr) return;
    const updatedQr = {
      ...primaryQr,
      ...patch,
    };
    onChange({
      ...design,
      qrCodes: [updatedQr, ...design.qrCodes.slice(1)],
      updatedAt: Date.now(),
    });
  };

  const updateTemplate = (templateId: TemplateId) => {
    const tpl = TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    onChange({
      ...design,
      templateId,
      name: tpl.name,
      dimensions: { ...tpl.defaultDimensions },
      qrCodes: design.qrCodes.map((q, idx) =>
        idx === 0 ? { ...q, sizeMm: tpl.defaultQrSizeMm, positionY: tpl.defaultQrPosY } : q
      ),
      texts: design.texts.map((t) =>
        t.id === 'headline-text' ? { ...t, yMm: tpl.defaultTextPosY } : t
      ),
      updatedAt: Date.now(),
    });
  };

  const updatePrintingMode = (mode: PrintingMode) => {
    onChange({
      ...design,
      printingMode: mode,
      updatedAt: Date.now(),
    });
  };

  const updateLogo = (patch: Partial<typeof design.logo>) => {
    onChange({
      ...design,
      logo: { ...design.logo, ...patch },
      updatedAt: Date.now(),
    });
  };

  return (
    <div className="divide-y divide-line rounded-card border border-line bg-surface text-ink shadow-sm overflow-hidden">
      {/* Template Archetype Selector */}
      <div className="px-5 py-4 flex flex-col gap-2">
        <label className="text-[12px] font-bold tracking-[0.14em] text-accent uppercase">Stand Archetype</label>
        <select
          value={design.templateId}
          onChange={(e) => updateTemplate(e.target.value as TemplateId)}
          className="rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink focus:outline-none focus:border-accent"
        >
          {TEMPLATES.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({t.category})
            </option>
          ))}
        </select>
      </div>

      {/* Printing Mode */}
      <div className="px-5 py-4 flex flex-col gap-2">
        <label className="text-[12px] font-bold tracking-[0.14em] text-accent uppercase">3D Printing Mode</label>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'raised', label: 'Raised (+Z)', desc: 'Fastest / Single-Color' },
              { id: 'recessed', label: 'Recessed (-Z)', desc: 'Debossed Negative Pockets' },
              { id: 'inlay', label: 'Dual-Color Inlay', desc: 'Flush Multi-Material' },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => updatePrintingMode(m.id)}
              className={`flex flex-col items-center justify-center p-2.5 rounded-control border text-xs text-center transition-all ${
                design.printingMode === m.id
                  ? 'border-accent bg-accent/10 text-accent font-semibold'
                  : 'border-line bg-alt text-muted hover:border-soft'
              }`}
            >
              <span>{m.label}</span>
              <span className="text-[10px] text-muted">{m.desc}</span>
            </button>
          ))}
        </div>
      </div>

      {/* QR Content & Payload Type */}
      {primaryQr && (
        <div className="px-5 py-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[12px] font-bold tracking-[0.14em] text-accent uppercase">QR Code Content</span>
            <select
              value={primaryQr.type}
              onChange={(e) => updateQrConfig({ type: e.target.value as QRType })}
              className="rounded-control border border-line bg-surface px-2 py-1 text-xs text-ink focus:outline-none focus:border-accent"
            >
              <option value="url">Website URL</option>
              <option value="upi">UPI Digital Payment</option>
              <option value="wifi">Wi-Fi Connect</option>
              <option value="whatsapp">WhatsApp Direct</option>
              <option value="instagram">Instagram Profile</option>
              <option value="google_review">Google Review</option>
              <option value="vcard">Contact Card (vCard)</option>
              <option value="menu">Digital Food Menu</option>
              <option value="email">Direct Email</option>
              <option value="phone">Direct Phone Call</option>
            </select>
          </div>

          {/* Dynamic Payload Form */}
          {primaryQr.type === 'url' && (
            <input
              type="url"
              placeholder="https://yourwebsite.com"
              value={primaryQr.fields.url}
              onChange={(e) => updateQrFields({ url: e.target.value })}
              className="w-full rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
            />
          )}

          {primaryQr.type === 'upi' && (
            <div className="flex flex-col gap-2">
              <input
                type="text"
                placeholder="Merchant VPA (e.g. merchant@okaxis)"
                value={primaryQr.fields.upiVpa}
                onChange={(e) => updateQrFields({ upiVpa: e.target.value })}
                className="w-full rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  placeholder="Payee Name"
                  value={primaryQr.fields.upiName}
                  onChange={(e) => updateQrFields({ upiName: e.target.value })}
                  className="rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                />
                <input
                  type="number"
                  aria-label="Optional amount (INR)"
                  placeholder="Optional Amount (INR)"
                  value={primaryQr.fields.upiAmount}
                  onChange={(e) => updateQrFields({ upiAmount: e.target.value })}
                  className="rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
                />
              </div>
            </div>
          )}

          {primaryQr.type === 'wifi' && (
            <div className="flex flex-col gap-2">
              <input
                type="text"
                placeholder="Network Name (SSID)"
                value={primaryQr.fields.wifiSsid}
                onChange={(e) => updateQrFields({ wifiSsid: e.target.value })}
                className="w-full rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
              />
              <input
                type="text"
                placeholder="Password"
                value={primaryQr.fields.wifiPassword}
                onChange={(e) => updateQrFields({ wifiPassword: e.target.value })}
                className="w-full rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
              />
            </div>
          )}

          {primaryQr.type === 'whatsapp' && (
            <div className="flex flex-col gap-2">
              <input
                type="text"
                placeholder="WhatsApp Phone with country code (+91...)"
                value={primaryQr.fields.whatsappPhone}
                onChange={(e) => updateQrFields({ whatsappPhone: e.target.value })}
                className="w-full rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
              />
              <input
                type="text"
                placeholder="Pre-filled greeting message"
                value={primaryQr.fields.whatsappMessage}
                onChange={(e) => updateQrFields({ whatsappMessage: e.target.value })}
                className="w-full rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
              />
            </div>
          )}

          {primaryQr.type === 'instagram' && (
            <input
              type="text"
              placeholder="@handle or full URL"
              value={primaryQr.fields.instagramHandle}
              onChange={(e) => updateQrFields({ instagramHandle: e.target.value })}
              className="w-full rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
            />
          )}

          {primaryQr.type === 'google_review' && (
            <input
              type="text"
              placeholder="Place ID or Google Business Review URL"
              value={primaryQr.fields.googlePlaceId}
              onChange={(e) => updateQrFields({ googlePlaceId: e.target.value })}
              className="w-full rounded-control border border-line bg-surface px-3 py-2 text-sm text-ink placeholder:text-muted focus:border-accent focus:outline-none"
            />
          )}

          {/* Error Correction & Quiet Zone */}
          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-line">
            <div>
              <label className="text-[11px] text-muted font-medium">Error Correction</label>
              <select
                value={primaryQr.errorCorrection}
                onChange={(e) => updateQrConfig({ errorCorrection: e.target.value as ErrorCorrectionLevel })}
                className="w-full mt-1 rounded-control border border-line bg-surface px-2 py-1 text-xs text-ink focus:outline-none focus:border-accent"
              >
                <option value="L">Level L (~7% recovery)</option>
                <option value="M">Level M (~15% recovery)</option>
                <option value="Q">Level Q (~25% recovery)</option>
                <option value="H">Level H (~30% recovery - Logo safe)</option>
              </select>
            </div>
            <div>
              <label className="text-[11px] text-muted font-medium">Quiet Zone (Modules)</label>
              <input
                type="number"
                aria-label="Quiet zone (modules)"
                min={2}
                max={8}
                value={primaryQr.quietZone}
                onChange={(e) => updateQrConfig({ quietZone: Math.max(2, parseInt(e.target.value, 10) || 4) })}
                className="w-full mt-1 rounded-control border border-line bg-surface px-2 py-1 text-xs text-ink focus:outline-none focus:border-accent"
              />
            </div>
          </div>
        </div>
      )}

      {/* Center Logo Controls & Validation Section */}
      <div className="px-5 py-4 flex flex-col gap-3">
        <div className="flex items-center justify-between">
          <div className="flex flex-col">
            <span className="text-[12px] font-bold tracking-[0.14em] text-accent uppercase">Optional Center Logo</span>
            <span className="text-[11px] text-muted">Requires scan verification &amp; Level H recovery</span>
          </div>
          <button
            type="button"
            onClick={() => updateLogo({ enabled: !design.logo.enabled })}
            className={`px-3 py-1 rounded-full text-xs font-semibold transition-all ${
              design.logo.enabled
                ? 'bg-accent text-on-accent'
                : 'bg-alt text-muted border border-line hover:text-ink'
            }`}
          >
            {design.logo.enabled ? 'ENABLED' : 'DISABLED'}
          </button>
        </div>

        {design.logo.enabled && (
          <div className="flex flex-col gap-2 pt-2 border-t border-line">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted">Logo Size (mm):</span>
              <span className="font-mono text-ink">{design.logo.sizeMm} mm</span>
            </div>
            <input
              type="range"
              min={10}
              max={28}
              value={design.logo.sizeMm}
              onChange={(e) => updateLogo({ sizeMm: parseInt(e.target.value, 10) })}
              className="w-full accent-accent"
            />

            {/* Logo Validation Safety Report */}
            {logoReport && (
              <div
                className={`p-3 rounded-control text-xs flex flex-col gap-1 border ${
                  logoReport.isValid
                    ? 'bg-[#e3f4ea] border-[#b7e1c8] text-[#17683f]'
                    : 'bg-[#fbe6e2] border-[#f3c5be] text-danger'
                }`}
              >
                <div className="flex items-center justify-between font-semibold">
                  <span>{logoReport.isValid ? '✓ Logo Geometry Safe' : '✗ Logo Validation Failed'}</span>
                  <span>Area: {logoReport.areaRatioPercent}% (Max 10%)</span>
                </div>
                {logoReport.issues.map((iss, i) => (
                  <p key={i} className="text-[11px] opacity-90">
                    • {iss.message}
                  </p>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Real-Time Printability Summary */}
      <div className="px-5 py-4 flex flex-col gap-2 text-xs">
        <span className="text-[12px] font-bold tracking-[0.14em] text-accent uppercase">Printability &amp; Scan Audit</span>
        <div className="grid grid-cols-2 gap-2 text-ink">
          <div>
            QR Module Width: <span className="font-mono font-bold text-accent">{qrValidation?.moduleSizeMm ?? 1.5} mm</span>
          </div>
          <div>
            Contrast Ratio: <span className="font-mono font-bold text-accent">{qrValidation?.contrastRatio ?? 21}:1</span>
          </div>
          <div>
            Estimated Volume: <span className="font-mono">{printability.estimatedVolumeCm3} cm³</span>
          </div>
          <div>
            Filament Weight: <span className="font-mono">{printability.estimatedFilamentGrams} g</span>
          </div>
        </div>

        {printability.warnings.length > 0 && (
          <div className="mt-2 flex flex-col gap-1">
            {printability.warnings.map((w, idx) => (
              <div
                key={idx}
                className={`p-2 rounded-control text-[11px] border ${
                  w.severity === 'error'
                    ? 'bg-[#fbe6e2] border-[#f3c5be] text-danger'
                    : 'bg-[#fdf8e1] border-[#f0d47a] text-[#7a5c00]'
                }`}
              >
                <strong>{w.title}:</strong> {w.detail}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
