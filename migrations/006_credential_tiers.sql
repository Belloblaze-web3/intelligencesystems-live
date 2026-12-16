-- Credential track shown on each program (card styling and filters).
-- badge     : skill badges + certificate of completion (short foundation programs)
-- certificate: certificate of completion on finishing all three levels
-- associate : associate certificate at intermediate level + program certificate
-- expert    : associate + program certificate + premium Expert Certificate (paid upgrade)
ALTER TABLE programs
  ADD COLUMN IF NOT EXISTS credential_tier text NOT NULL DEFAULT 'certificate'
  CHECK (credential_tier IN ('badge','certificate','associate','expert'));

UPDATE programs SET credential_tier = CASE slug
  WHEN 'python-programming' THEN 'badge'
  WHEN 'digital-marketing-growth' THEN 'badge'
  WHEN 'web-development' THEN 'certificate'
  WHEN 'data-science-analytics' THEN 'certificate'
  WHEN 'data-engineering-sql' THEN 'associate'
  WHEN 'cybersecurity-foundations' THEN 'associate'
  WHEN 'cloud-devops' THEN 'associate'
  WHEN 'artificial-intelligence' THEN 'expert'
  WHEN 'machine-learning' THEN 'expert'
  WHEN 'generative-ai-llm' THEN 'expert'
  ELSE credential_tier END
WHERE slug IN ('python-programming','digital-marketing-growth','web-development','data-science-analytics',
  'data-engineering-sql','cybersecurity-foundations','cloud-devops','artificial-intelligence','machine-learning','generative-ai-llm');
