"use client";

import { useMemo } from "react";
import { encodeBarcode } from "@/lib/barcodeEncoder";
import { getBusinessInitials } from "@/lib/barcodeLayouts";
import type { StickerPrintConfig } from "@/lib/barcodePrint";

interface BarcodeStickerPreviewProps {
  config: StickerPrintConfig;
  compact?: boolean;
}

function formatPriceValue(val: number): string {
  const n = Number(val) || 0;
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
}

export default function BarcodeStickerPreview({
  config,
  compact = false,
}: BarcodeStickerPreviewProps) {
  const encoded = useMemo(
    () => encodeBarcode(config.barcode || "11508695", config.symbology),
    [config.barcode, config.symbology]
  );

  const storeInitials = useMemo(
    () => getBusinessInitials(config.businessName || "Madhu Creations"),
    [config.businessName]
  );

  const templateStyle = config.templateStyle || "standard";
  const barHeight = compact ? 30 : Math.max(28, Math.min(54, config.barcodeHeightPx || 40));

  if (templateStyle === "default" || templateStyle === "size" || templateStyle === "offer") {
    const isDefault = templateStyle === "default";
    const isSize = templateStyle === "size";
    const mrpDisplay = formatPriceValue(
      config.mrpPrice > 0 ? config.mrpPrice : config.salePrice
    );
    const saleDisplay = formatPriceValue(config.salePrice);

    return (
      <div className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 shadow-2xs text-zinc-950 font-sans">
        {/* Row 1: ITEM + Store Initials */}
        <div className="flex items-center justify-between text-[11px] font-extrabold leading-tight">
          <span className="truncate uppercase">
            ITEM: {config.productTitle || "PRODUCT"}
          </span>
          <span className="shrink-0 pl-2">{storeInitials}</span>
        </div>

        {/* Default Layout Rows 2 & 3 */}
        {isDefault && (
          <div className="mt-0.5 space-y-0.5 text-[9px] font-bold leading-tight text-zinc-900">
            <div className="grid grid-cols-2 gap-2">
              <div className="flex items-center gap-2 min-w-0">
                {config.size ? (
                  <>
                    <span className="w-10 shrink-0">SIZE:</span>
                    <span className="truncate uppercase">{config.size}</span>
                  </>
                ) : null}
              </div>
              <div className="flex items-center gap-2 min-w-0">
                {config.color ? (
                  <>
                    <span className="w-12 shrink-0">COLOUR:</span>
                    <span className="truncate uppercase">{config.color}</span>
                  </>
                ) : null}
              </div>
            </div>
            {config.design && (
              <div className="flex items-center gap-2 min-w-0">
                <span className="w-10 shrink-0">DESIGN:</span>
                <span className="truncate uppercase">{config.design}</span>
              </div>
            )}
          </div>
        )}

        {/* Size Layout Row 2 */}
        {isSize && (config.size || config.design || config.color) && (
          <div className="mt-0.5 grid grid-cols-3 items-center text-[8.5px] font-bold leading-tight text-zinc-900">
            <span className="truncate text-left uppercase">
              {config.size ? `SIZE: ${config.size}` : ""}
            </span>
            <span className="truncate text-center uppercase">
              {config.design ? `DESIGN: ${config.design}` : ""}
            </span>
            <span className="truncate text-right uppercase">
              {config.color ? `C: ${config.color}` : ""}
            </span>
          </div>
        )}

        {/* Barcode + Digits */}
        <div className="mt-1.5 px-2">
          <svg
            viewBox={`0 0 ${encoded.totalWidth} ${barHeight}`}
            preserveAspectRatio="none"
            style={{
              width: "100%",
              height: `${templateStyle === "offer" ? Math.min(44, barHeight + 4) : barHeight}px`,
              display: "block",
              shapeRendering: "crispEdges",
            }}
          >
            {encoded.bars.map((bar, idx) => (
              <rect
                key={idx}
                x={bar.x}
                y={0}
                width={bar.w}
                height={barHeight}
                fill="#09090b"
              />
            ))}
          </svg>
          {config.showBarcodeDigits !== false && (
            <div className="text-center text-[11px] font-extrabold tracking-[0.14em] mt-0.5 leading-none">
              {config.barcode}
            </div>
          )}
        </div>

        {/* Bottom Price Block */}
        {isDefault ? (
          <div className="mt-2 flex items-baseline justify-center gap-3">
            <span className="text-[11px] font-extrabold">MRP:</span>
            <span className="text-base font-black leading-none">{mrpDisplay}</span>
          </div>
        ) : (
          <div className="mt-1.5 flex flex-col items-center">
            <div className="flex items-center gap-2.5">
              <span className="text-[10px] font-extrabold">MRP:</span>
              <div className="relative flex h-6 min-w-[60px] items-center justify-center border border-zinc-900 px-3 text-[11px] font-extrabold">
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                >
                  <line
                    x1="0"
                    y1="0"
                    x2="100"
                    y2="100"
                    stroke="#09090b"
                    strokeWidth="2.5"
                  />
                </svg>
                <span className="relative z-10 bg-white/80 px-1 leading-none">
                  {formatPriceValue(config.mrpPrice)}
                </span>
              </div>
            </div>
            <div className="mt-0.5 flex items-baseline gap-2.5">
              <span className="text-[10px] font-extrabold tracking-tight">
                {isSize ? "OFFER PRICE" : "OFFER PRICE:"}
              </span>
              <span className="min-w-[60px] text-center text-sm font-black leading-none">
                {saleDisplay}
              </span>
            </div>
          </div>
        )}
      </div>
    );
  }

  // Standard / Custom Layout Preview
  const subParts = [
    config.showBrand && config.brandName ? config.brandName : "",
    config.showSize && config.size ? `Sz:${config.size}` : "",
    config.showColor && config.color ? config.color : "",
    config.showDesign && config.design ? config.design : "",
    config.showCategory && config.categoryName ? config.categoryName : "",
  ].filter(Boolean);

  return (
    <div className="w-full rounded-lg bg-white px-4 py-3 flex flex-col items-center justify-center text-center shadow-2xs border border-dashed border-zinc-300">
      {config.showBusinessName && (
        <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#107548] truncate max-w-full">
          {config.businessName}
        </div>
      )}
      {config.showProductName && (
        <div className="text-xs font-bold text-zinc-900 truncate max-w-full mt-0.5">
          {config.productTitle}
        </div>
      )}
      {subParts.length > 0 && (
        <div className="text-[10.5px] font-semibold text-zinc-500 truncate max-w-full">
          {subParts.join(" / ")}
        </div>
      )}

      <div className="w-full my-2 px-1">
        <svg
          viewBox={`0 0 ${encoded.totalWidth} ${barHeight}`}
          preserveAspectRatio="none"
          style={{
            width: "100%",
            height: `${barHeight}px`,
            display: "block",
            shapeRendering: "crispEdges",
          }}
        >
          {encoded.bars.map((bar, idx) => (
            <rect
              key={idx}
              x={bar.x}
              y={0}
              width={bar.w}
              height={barHeight}
              fill="#09090b"
            />
          ))}
        </svg>
      </div>

      {config.showBarcodeDigits && (
        <div className="text-xs font-mono font-bold tracking-[0.14em] text-zinc-900">
          {config.barcode}
        </div>
      )}

      {(config.showShortCode || config.showMrp || config.showDiscount || config.showSalePrice) && (
        <div className="mt-1.5 flex flex-wrap items-center justify-center gap-2 text-xs">
          {config.showShortCode && config.shortcode && (
            <span className="font-mono text-[11px] font-semibold text-zinc-500">
              SC: {config.shortcode}
            </span>
          )}
          {config.showMrp && config.mrpPrice > 0 && (
            <span className="font-mono text-[11px] line-through text-zinc-400">
              MRP ₹{config.mrpPrice.toFixed(0)}
            </span>
          )}
          {config.showDiscount && (config.discountRupees ?? 0) > 0 && (
            <span className="font-mono text-[10px] font-semibold text-emerald-700">
              Save ₹{Number(config.discountRupees).toFixed(0)}
            </span>
          )}
          {config.showSalePrice && (
            <span className="font-mono font-extrabold text-zinc-900">
              ₹{config.salePrice.toFixed(2)}
            </span>
          )}
        </div>
      )}
    </div>
  );
}
