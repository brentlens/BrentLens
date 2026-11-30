export const convertToDecimal = (val: string | number): string => {
  // return Number(val).toFixed(1);
  return Math.round(Number(val)).toString();
};

export const priceFormatter = (val:string ):string => {
  if(val.includes('-')) return `-$${convertToDecimal(val)}`
  return `+$${convertToDecimal(val)}`
}

export const percentFormatter = (val:string ):string => {
  if(val.includes('-')) return `-${convertToDecimal(val)}%`
  return `+${convertToDecimal(val)}%`
}

export  const formatCurrency = (val: number, showSign: boolean = true) => {
    const sign = val >= 0 ? "+" : "";
    const formatted = Math.abs(val).toLocaleString("en-US");
    return showSign ? `${sign}$${formatted}` : `$${formatted}`;
  };