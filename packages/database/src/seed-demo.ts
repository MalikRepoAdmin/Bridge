import 'dotenv/config';
import { argon2id, hash } from 'argon2';
import { createDatabaseClient } from './client.js';

const prisma = createDatabaseClient();
const demoId = (kind: number, index: number) =>
  `00000000-0000-4000-8000-${String(kind * 1000 + index).padStart(12, '0')}`;
const appEnv = process.env.APP_ENV ?? process.env.NODE_ENV ?? 'local';
const enabled = process.env.DEMO_SEED_ENABLED === 'true';
const password = process.env.DEMO_PASSWORD;

if (appEnv === 'production' || process.env.NODE_ENV === 'production') {
  throw new Error('Seed demo dinonaktifkan di environment production.');
}
if (!enabled) {
  throw new Error('Set DEMO_SEED_ENABLED=true untuk menjalankan seed demo secara eksplisit.');
}
if (!password || password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
  throw new Error('DEMO_PASSWORD wajib minimal 8 karakter dan memuat huruf serta angka.');
}

const seekerNames = [
  'Alya Putri', 'Bagas Pratama', 'Citra Maharani', 'Dimas Saputra', 'Eka Lestari',
  'Fajar Ramadhan', 'Gita Anggraini', 'Hana Safitri', 'Indra Wijaya', 'Jihan Amelia',
  'Kevin Santoso', 'Laras Wulandari', 'Miko Firmansyah', 'Nadia Permata', 'Oscar Hidayat',
  'Putri Nabila', 'Rafi Akbar', 'Salsa Kirana', 'Tegar Maulana', 'Ulya Rahma',
  'Vino Kurniawan', 'Wulan Sari', 'Yoga Prakoso', 'Zahra Azzahra', 'Aditya Nugraha',
  'Bunga Cahyani', 'Cahyo Wibowo', 'Dewi Kartika', 'Evan Saputra', 'Farah Nurdin',
];
const employerNames = [
  'Nusa Digital Labs', 'Karya Teknologi Indonesia', 'Langit Data Nusantara', 'Sagara Fintek',
  'Ruang Belajar Teknologi', 'Arunika Commerce', 'Lintas Awan Solusi', 'Pijar Kreatif Digital',
];
const adminEmails = ['admin1@bridge.local', 'admin2@bridge.local'];
const skillNames = [
  ['TypeScript', 'Backend'], ['Node.js', 'Backend'], ['PostgreSQL', 'Data'], ['React', 'Frontend'],
  ['Docker', 'Cloud & DevOps'], ['Redis', 'Backend'], ['Python', 'Data & AI'], ['Laravel', 'Backend'],
  ['AWS', 'Cloud & DevOps'], ['Figma', 'Frontend'], ['Komunikasi', 'Soft Skills'], ['Git', 'Tools'],
];
const jobTitles = [
  'Backend Engineer', 'Frontend Engineer', 'Full Stack Developer', 'Data Analyst',
  'Software Engineer', 'DevOps Engineer', 'QA Automation Engineer', 'Product Designer',
];

async function main(): Promise<void> {
  const passwordHash = await hash(password!, {
    type: argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
  const now = new Date();
  const skills = new Map<string, string>();

  for (const [name, category] of skillNames) {
    const skill = await prisma.skill.upsert({
      where: { name: name.trim() },
      create: { name: name.trim(), category },
      update: { category },
    });
    skills.set(name.trim(), skill.id);
  }

  for (let index = 0; index < employerNames.length; index += 1) {
    const email = `employer${String(index + 1).padStart(2, '0')}@bridge.local`;
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing && existing.role !== 'employer') {
      throw new Error(`${email} sudah terdaftar dengan role ${existing.role}.`);
    }
    const user = await prisma.user.upsert({
      where: { email },
      create: { email, passwordHash, role: 'employer', consentAt: now },
      update: { passwordHash, deletedAt: null, disabledAt: null },
    });
    const company = await prisma.company.upsert({
      where: { ownerUserId: user.id },
      create: {
        ownerUserId: user.id,
        name: employerNames[index],
        industry: ['Teknologi', 'Fintech', 'E-commerce', 'Pendidikan'][index % 4],
        location: ['Jakarta', 'Bandung', 'Yogyakarta', 'Surabaya'][index % 4],
        description: `${employerNames[index]} mengembangkan produk digital untuk pelanggan di Indonesia.`,
        verificationStatus: index < 3 ? 'verified' : index < 6 ? 'pending' : 'rejected',
        verificationReason: index >= 6 ? 'Mohon lengkapi informasi perusahaan.' : null,
      },
      update: {
        name: employerNames[index],
        industry: ['Teknologi', 'Fintech', 'E-commerce', 'Pendidikan'][index % 4],
        location: ['Jakarta', 'Bandung', 'Yogyakarta', 'Surabaya'][index % 4],
      },
    });

    const job = await prisma.job.upsert({
      where: { id: demoId(1, index + 1) },
      create: {
        id: demoId(1, index + 1),
        companyId: company.id,
        title: jobTitles[index],
        responsibilities: `Berkolaborasi dengan tim untuk mengembangkan produk ${jobTitles[index].toLowerCase()}.`,
        qualifications: 'Memiliki portofolio atau pengalaman proyek yang relevan.',
        location: company.location,
        isRemote: index % 3 === 0,
        jobType: index % 4 === 0 ? 'internship' : 'full_time',
        salaryMin: 8_000_000 + index * 500_000,
        salaryMax: 14_000_000 + index * 500_000,
        status: 'open',
        publishedAt: new Date(now.getTime() - (index + 1) * 86_400_000),
      },
      update: {
        title: jobTitles[index],
        status: 'open',
      },
    });
    const skillId = [...skills.values()][index % skills.size];
    await prisma.jobSkill.upsert({
      where: { jobId_skillId: { jobId: job.id, skillId } },
      create: { jobId: job.id, skillId, isRequired: true, minLevel: 3 },
      update: { isRequired: true, minLevel: 3 },
    });
    await prisma.jobCriterion.upsert({
      where: { id: demoId(2, index + 1) },
      create: {
        id: demoId(2, index + 1),
        jobId: job.id,
        type: 'experience',
        description: 'Memiliki pengalaman proyek relevan',
        weight: 30,
        isMandatory: false,
      },
      update: { jobId: job.id },
    });
  }

  for (let index = 0; index < seekerNames.length; index += 1) {
    const email = `seeker${String(index + 1).padStart(2, '0')}@bridge.local`;
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing && existing.role !== 'seeker') {
      throw new Error(`${email} sudah terdaftar dengan role ${existing.role}.`);
    }
    const user = await prisma.user.upsert({
      where: { email },
      create: { email, passwordHash, role: 'seeker', consentAt: now },
      update: { passwordHash, deletedAt: null, disabledAt: null },
    });
    const profile = await prisma.seekerProfile.upsert({
      where: { userId: user.id },
      create: {
        userId: user.id,
        fullName: seekerNames[index],
        phone: `+62812${String(index + 1).padStart(8, '0')}`,
        location: ['Jakarta', 'Bandung', 'Yogyakarta', 'Surabaya'][index % 4],
        preferredJobType: index % 5 === 0 ? 'internship' : 'full_time',
        expectedSalary: 7_000_000 + index * 250_000,
        headline: `${jobTitles[index % jobTitles.length]} dengan pengalaman proyek`,
        isSearchable: index % 4 !== 0,
      },
      update: {
        fullName: seekerNames[index],
        headline: `${jobTitles[index % jobTitles.length]} dengan pengalaman proyek`,
        isSearchable: index % 4 !== 0,
      },
    });
    await prisma.education.upsert({
      where: { id: demoId(3, index + 1) },
      create: {
        id: demoId(3, index + 1),
        seekerId: profile.id,
        institution: ['Universitas Indonesia', 'Institut Teknologi Bandung', 'Universitas Gadjah Mada'][index % 3],
        degree: 's1',
        major: ['Informatika', 'Sistem Informasi', 'Teknik Komputer'][index % 3],
        startDate: new Date('2021-08-01T00:00:00.000Z'),
        endDate: new Date('2025-07-01T00:00:00.000Z'),
      },
      update: { seekerId: profile.id },
    });
    const skillId = [...skills.values()][index % skills.size];
    await prisma.seekerSkill.upsert({
      where: { seekerId_skillId: { seekerId: profile.id, skillId } },
      create: { seekerId: profile.id, skillId, level: 2 + (index % 4), years: 1 + (index % 3) },
      update: { level: 2 + (index % 4), years: 1 + (index % 3) },
    });
    const cv = await prisma.cv.upsert({
      where: { id: demoId(4, index + 1) },
      create: {
        id: demoId(4, index + 1),
        seekerId: profile.id,
        source: 'builder',
        parseStatus: 'success',
        parsedData: {
          full_name: seekerNames[index],
          headline: `${jobTitles[index % jobTitles.length]} dengan pengalaman proyek`,
          skills: [skillNames[index % skillNames.length][0]],
        },
      },
      update: { seekerId: profile.id, parseStatus: 'success' },
    });

    const jobId = demoId(1, index % employerNames.length + 1);
    await prisma.application.upsert({
      where: { jobId_seekerId: { jobId, seekerId: profile.id } },
      create: {
        jobId,
        seekerId: profile.id,
        cvId: cv.id,
        coverLetter: `Saya tertarik dengan posisi ${jobTitles[index % jobTitles.length]} dan memiliki proyek relevan.`,
        status: (['submitted', 'screening', 'interview', 'accepted', 'rejected'] as const)[index % 5],
        appliedAt: new Date(now.getTime() - (index % 25) * 86_400_000),
      },
      update: { cvId: cv.id },
    });
  }

  for (const email of adminEmails) {
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing && existing.role !== 'admin') {
      throw new Error(`${email} sudah terdaftar dengan role ${existing.role}.`);
    }
    await prisma.user.upsert({
      where: { email },
      create: { email, passwordHash, role: 'admin', consentAt: now },
      update: { passwordHash, deletedAt: null, disabledAt: null },
    });
  }

  console.log('[seed:demo] 30 seeker, 8 employer, 2 admin, 8 lowongan, dan 30 lamaran siap.');
  console.log('[seed:demo] Akun: seeker01..30@bridge.local, employer01..08@bridge.local, admin1..2@bridge.local');
  console.log('[seed:demo] Semua akun memakai DEMO_PASSWORD dari environment.');
}

main()
  .catch((error: unknown) => {
    console.error('[seed:demo] Gagal:', error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => prisma.$disconnect());
