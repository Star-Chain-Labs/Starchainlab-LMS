/** @type {import('next').NextConfig} */
module.exports = {
  serverExternalPackages: ['@prisma/client', '@prisma/adapter-pg', 'pg', 'bcryptjs'],
  poweredByHeader: false,
};
