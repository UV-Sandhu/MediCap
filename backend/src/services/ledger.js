export async function writeLedger(
  conn,
  {
    stationId,
    batchId,
    conditionStatus,
    transactionType,
    quantityChange,
    performedBy,
    transferId = null,
    notes = null
  }
) {
  const [result] = await conn.query(
    `INSERT INTO stock_transactions
       (station_id, batch_id, condition_status, transaction_type, quantity_change, performed_by, transfer_id, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      stationId,
      batchId,
      conditionStatus,
      transactionType,
      quantityChange,
      performedBy,
      transferId,
      notes
    ]
  );
  return result.insertId;
}

export default {
  writeLedger
};
