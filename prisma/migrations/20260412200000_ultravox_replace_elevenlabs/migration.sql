-- Replace ElevenLabs with Ultravox as the sole voice provider

-- Add Ultravox corpus fields to Agent
ALTER TABLE "Agent" ADD COLUMN "ultravoxCorpusId" TEXT;

-- Add Ultravox fields to KnowledgeBaseDocument
ALTER TABLE "KnowledgeBaseDocument" ADD COLUMN "ultravoxCorpusId" TEXT;
ALTER TABLE "KnowledgeBaseDocument" ADD COLUMN "ultravoxSourceId" TEXT;

-- Change default provider from ELEVENLABS to ULTRAVOX
ALTER TABLE "Agent" ALTER COLUMN "provider" SET DEFAULT 'ULTRAVOX';

-- Change default voice from rachel to Mark
ALTER TABLE "Agent" ALTER COLUMN "voice" SET DEFAULT 'Mark';
