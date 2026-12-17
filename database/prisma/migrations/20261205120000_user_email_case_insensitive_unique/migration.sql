-- Case-insensitive uniqueness for User.email. Prisma cannot express an expression index, so it lives only in SQL.
CREATE UNIQUE INDEX "User_email_lower_key" ON "User" (lower(email));
