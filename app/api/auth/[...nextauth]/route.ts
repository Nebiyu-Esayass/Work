import NextAuth from '@auth/nextjs';
import { authConfig } from '@/lib/auth';

export const { GET, POST } = NextAuth(authConfig);
