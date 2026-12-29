**Where does the transaction start, where does it end, and who decides?**

## The transfer

Accounts: Ada 100, Ben 50. Move 30. Between the debit and the credit, 30 has left one account and arrived nowhere. The rule "the total is 150" is false for a moment, and nobody else should see that moment.

`transactions.ts` keeps the shape and leaves out the database:

```ts
transaction(() => {
  debit();
  credit();
});
```

I like that `transfer` does not know *how* the transaction works. The caller owns it, so `debit` and `credit` must not commit by themselves.

## Four runs

I passed in real SQLite callbacks. The table has `CHECK (balance >= 0)`, and my helper throws if an `UPDATE` changes no row.

| Run | Transaction? | What happens | Ada | Ben |
| --- | :---: | --- | ---: | ---: |
| 1 | yes | all fine | 70 | 80 |
| 2 | **no** | credit goes to account 9, throws | 40 | 80 |
| 3 | yes | same failure | 70 | 80 |
| 4 | yes | Ada tries to send 500 | 70 | 80 |

(I put Ada back to 70 after run 2.)

Run 2 is the horror story: the total fell from 150 to 120. In run 3 the same error leaves no trace, because the exception reaches the transaction owner, which rolls back.

### The trap I fell into

An `UPDATE` that matches no row is **not an error**. In my first version the credit to account 9 changed 0 rows, nothing threw, and the transaction happily *committed* the lost money. Atomicity protects me from half-finished work, not from a wrong program. Check the number of changed rows!

## ACID in my words

- **A**tomicity: all or nothing
- **C**onsistency: declared rules hold at commit; undeclared rules are my problem
- **I**solation: others do not see the middle
- **D**urability: once committed, it survives a crash

## What goes inside?

Inside:

1. reads that the decision depends on
2. all writes that must agree with each other

Outside:

- e-mails, HTTP calls, anything a rollback cannot undo
- slow calculations that can be done first
- waiting for a user

If a message must be sent *because* of a commit, write "send this" to a table in the same transaction and let another job send it afterwards. The lecturer called this an **outbox**.

> Comment in the file: do not hold a synchronous SQLite transaction across an `await`. I asked about this below.

## Questions for the seminar

- [x] Does a failed `CHECK` undo the whole transaction by itself? → Not in SQLite: it undoes the *statement*, and the transaction stays open until I roll back. In PostgreSQL the transaction is aborted and accepts nothing useful until `ROLLBACK`.
- [ ] Savepoints: when are they worth it?
- [ ] What if the program dies after `COMMIT` but before it tells the user?
