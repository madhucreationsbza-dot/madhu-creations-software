import type { SettledBill } from "./salesTypes";

export interface BillDiscountSummary {
  grossSubtotal: number;
  itemDiscountTotal: number;
  additionalDiscount: number;
  customerDiscount: number;
  couponDiscount: number;
  totalDiscount: number;
  returnDeduction: number;
  exchangeItemDeduction: number;
}

export function computeBillDiscountSummary(bill: SettledBill): BillDiscountSummary {
  let grossSubtotal = 0;
  let itemDiscountTotal = 0;
  let itemAdditionalTotal = 0;
  let returnDeduction = 0;
  let exchangeItemDeduction = 0;

  for (const item of bill.items || []) {
    const qty = Math.max(1, Number(item.quantity) || 1);
    const saleUnit = Math.abs(Number(item.price) || 0);

    if (item.lineType === "return") {
      returnDeduction += Math.abs(Number(item.total) || saleUnit * qty);
      continue;
    }
    if (item.lineType === "exchange") {
      exchangeItemDeduction += Math.abs(Number(item.total) || saleUnit * qty);
      continue;
    }

    const listUnit =
      typeof item.listPrice === "number" && item.listPrice > saleUnit
        ? item.listPrice
        : saleUnit;
    const perUnitMrpDisc = Math.max(0, listUnit - saleUnit);
    const lineItemDisc = perUnitMrpDisc * qty + (Number(item.discount) || 0);
    grossSubtotal += listUnit * qty;
    itemDiscountTotal += lineItemDisc;
    itemAdditionalTotal += Math.max(0, Number(item.additionalDiscount) || 0);
  }

  const additionalDiscount =
    itemAdditionalTotal > 0
      ? itemAdditionalTotal
      : typeof bill.additionalDiscountAmount === "number"
        ? Math.max(0, bill.additionalDiscountAmount)
        : 0;
  const customerDiscount = Number(bill.customerDiscountAmount) || 0;
  const couponDiscount =
    typeof bill.couponDiscountAmount === "number"
      ? bill.couponDiscountAmount
      : Math.max(0, (Number(bill.discountAmount) || 0) - customerDiscount);
  const totalDiscount =
    itemDiscountTotal + additionalDiscount + customerDiscount + couponDiscount;

  return {
    grossSubtotal: Math.round((typeof bill.grossSubtotal === "number" ? bill.grossSubtotal : grossSubtotal) * 100) / 100,
    itemDiscountTotal: Math.round(itemDiscountTotal * 100) / 100,
    additionalDiscount: Math.round(additionalDiscount * 100) / 100,
    customerDiscount: Math.round(customerDiscount * 100) / 100,
    couponDiscount: Math.round(couponDiscount * 100) / 100,
    totalDiscount: Math.round(totalDiscount * 100) / 100,
    returnDeduction:
      Math.round(
        (returnDeduction > 0 ? returnDeduction : Number(bill.returnDeductionAmount) || 0) * 100
      ) / 100,
    exchangeItemDeduction:
      Math.round(
        (exchangeItemDeduction > 0
          ? exchangeItemDeduction
          : Number(bill.exchangeItemDeductionAmount) || 0) * 100
      ) / 100,
  };
}
