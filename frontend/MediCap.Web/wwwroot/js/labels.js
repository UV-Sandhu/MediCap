export function alertTitle(alertType) {
  switch (alertType) {
    case 'Temperature_Deviation': return 'Temperature breach';
    case 'Low_Stock': return 'Low stock';
    case 'Near_Expiry': return 'Near expiry';
    case 'Pending_Transfer': return 'Pending transfer';
    default: return alertType ? String(alertType).replaceAll('_', ' ') : 'Alert';
  }
}

export function shortStation(name) {
  if (!name) return '';
  const idx = String(name).indexOf('-');
  return idx > 0 ? String(name).slice(0, idx).trim() : String(name).trim();
}

export function stockStatusLabel(status) {
  switch (status) {
    case 'NearExpiry': return 'Near expiry';
    case 'OK': return 'OK';
    case 'Low': return 'Low';
    case 'Expired': return 'Expired';
    case 'Quarantined': return 'Quarantined';
    case 'Damaged': return 'Damaged';
    default: return status || 'Unknown';
  }
}

export function roleLabel(role, stationName) {
  if (String(role).toLowerCase() === 'admin') {
    return 'Master Control';
  }
  const shortName = shortStation(stationName);
  return shortName ? `${shortName} Operator` : 'Operator';
}
