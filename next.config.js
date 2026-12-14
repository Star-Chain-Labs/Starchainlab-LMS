/** @type {import('next').NextConfig} */
module.exports = {
  experimental: { serverComponentsExternalPackages: ['@prisma/client', '@prisma/adapter-pg', 'pg', 'bcryptjs'] },
  poweredByHeader: false,
};
