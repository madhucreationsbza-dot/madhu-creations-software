import type { SettledBill } from "./salesTypes";

export interface BillDiscountSummary {
  grossSubtotal: number;
  itemDiscountTotal: number;
  customerDiscount: number;
  couponDiscount: number;
  totalDiscount: number;
}

export function computeBillDiscountSummary(bill: SettledBill): BillDiscountSummary {
  let grossSubtotal = 0;
  let itemDiscountTotal = 0;

  for (const item of bill.items || []) {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const saleUnit = Number(item.price) || 0;
    const listUnit =
      typeof item.listPrice === "number" && item.listPrice > saleUnit
        ? item.listPrice
        : saleUnit;
    const perUnitMrpDisc = Math.max(0, listUnit - saleUnit);
    const lineItemDisc = perUnitMrpDisc * qty + (Number(item.discount) || 0);
    grossSubtotal += listUnit * qty;
    itemDiscountTotal += lineItemDisc;
  }

  const customerDiscount = Number(bill.customerDiscountAmount) || 0;
  const couponDiscount =
    typeof bill.couponDiscountAmount === "number"
      ? bill.couponDiscountAmount
      : Math.max(0, (Number(bill.discountAmount) || 0) - customerDiscount);
  const totalDiscount = itemDiscountTotal + customerDiscount + couponDiscount;

  return {
    grossSubtotal: Math.round((bill.grossSubtotal || grossSubtotal) * 100) / 100,
    itemDiscountTotal: Math.round(itemDiscountTotal * 100) / 100,
    customerDiscount: Math.round(customerDiscount * 100) / 100,
    couponDiscount: Math.round(couponDiscount * 100) / 100,
    totalDiscount: Math.round(totalDiscount * 100) / 100,
  };
}
