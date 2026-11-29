import { AsyncLocalStorage } from 'node:async_hooks';

export function adaptDatabase(client) {
  const active = new AsyncLocalStorage();
  let queue = Promise.resolve();
  const execute = (sql, args) => (active.getStore() || client).execute({ sql, args });
  return {
    prepare(sql) {
      return {
        async get(...args) { return (await execute(sql, args)).rows[0]; },
        async all(...args) { return (await execute(sql, args)).rows; },
        async run(...args) { return { changes: (await execute(sql, args)).rowsAffected }; }
      };
    },
    async exec(sql) { await client.executeMultiple(sql); },
    // The client rejects a transaction while another one holds its connection (TRANSACTION_ACTIVE, or SQLITE_BUSY on
    // a file), so this process runs its write transactions one at a time. A transaction opened inside another joins it.
    transaction(fn) {
      if (active.getStore()) return fn();
      const turn = queue.then(async () => {
        const tx = await client.transaction('write');
        try { const result = await active.run(tx, fn); await tx.commit(); return result; }
        catch (error) { await tx.rollback(); throw error; }
        finally { tx.close(); }
      });
      queue = turn.catch(() => {});
      return turn;
    },
    close() { client.close(); }
  };
}
