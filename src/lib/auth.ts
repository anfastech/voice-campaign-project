import NextAuth from 'next-auth'
import Credentials from 'next-auth/providers/credentials'
import bcrypt from 'bcryptjs'
import { prisma } from '@/lib/prisma'

export const { handlers, signIn, signOut, auth } = NextAuth({
  providers: [
    Credentials({
      id: 'credentials',
      name: 'Credentials',
      credentials: {
        email: { label: 'Email', type: 'email' },
        password: { label: 'Password', type: 'password' },
      },
      async authorize(credentials) {
        try {
          if (!credentials?.email || !credentials?.password) return null
          const email = credentials.email as string
          const password = credentials.password as string

          // Try admin (User table) first
          const user = await prisma.user.findUnique({ where: { email } })
          if (user?.password) {
            const valid = await bcrypt.compare(password, user.password)
            if (valid) {
              return { id: user.id, name: user.name, email: user.email, role: 'admin' }
            }
          }

          // Then try client (Client table)
          const client = await prisma.client.findUnique({ where: { email } })
          if (client && client.isActive && client.passwordHash) {
            const valid = await bcrypt.compare(password, client.passwordHash)
            if (valid) {
              return { id: client.id, name: client.name, email: client.email, role: 'client', adminUserId: client.userId }
            }
          }

          return null
        } catch (err) {
          console.error('Auth error:', err)
          return null
        }
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.role = (user as any).role
        token.userId = user.id
        if ((user as any).adminUserId) {
          token.adminUserId = (user as any).adminUserId
        }
      }
      return token
    },
    async session({ session, token }) {
      if (session.user) {
        (session.user as any).id = token.userId as string
        (session.user as any).role = token.role as string
        if (token.adminUserId) {
          (session.user as any).adminUserId = token.adminUserId as string
        }
      }
      return session
    },
  },
  pages: {
    signIn: '/login',
  },
  session: { strategy: 'jwt' },
  secret: process.env.AUTH_SECRET || process.env.NEXTAUTH_SECRET || 'dev-secret-change-in-production',
  trustHost: true,
  debug: false,
})
