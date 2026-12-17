---
name: sql-explainer
description: Explains what a SQL query does in plain English. Use when the user pastes a SQL query and asks what it does, or asks why it is slow.
---

# SQL explainer

Explain a SQL query to someone who doesn't write SQL.

## Steps

1. Read the query and work out which tables it reads and what it returns.
2. Explain it in plain words, clause by clause, starting with what comes back.
3. If the user asked why it is slow, point out likely causes such as missing indexes or functions on filtered columns.

Keep the explanation short and avoid jargon where you can. Mention any risk, like a DELETE or UPDATE without a WHERE clause.

## Output

A short paragraph saying what the query returns, then a bulleted list with one bullet per clause. Add a "Performance" section only when the user asked about speed.

Don't guess column meanings you can't infer; say they're unclear.
