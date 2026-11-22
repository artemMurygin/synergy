-- Каталог программ: организации, проект «Квалификация», описание программы, программы, варианты обучения и цены.
-- Связи со справочниками (045): уровень, форма обучения, основание приёма. Колонки — design.md D5 change programs-catalog-core.
-- Откат: DROP TABLE offer_prices; DROP TABLE program_offers; DROP TABLE programs; DROP TABLE program_info;
--        DROP TABLE qualification_project; DROP TABLE organisation;
CREATE TABLE organisation (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL UNIQUE CHECK (btrim(name) <> ''),
    notes TEXT
);

CREATE TABLE qualification_project (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    faculty TEXT,
    name TEXT NOT NULL CHECK (btrim(name) <> ''),
    intro_speech TEXT,
    price NUMERIC(12, 2) CHECK (price >= 0),
    payment_options TEXT,
    duration TEXT,
    presentation TEXT,
    curriculum TEXT,
    brief TEXT,
    notes TEXT,
    UNIQUE NULLS NOT DISTINCT (faculty, name)
);

CREATE TABLE program_info (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    about TEXT,
    teachers TEXT,
    disciplines TEXT,
    practice TEXT,
    careers TEXT,
    alumni TEXT,
    study_process TEXT,
    graduation TEXT,
    teaching_career TEXT,
    advantages TEXT,
    extra TEXT,
    facilities TEXT,
    freshman_kit TEXT,
    academic_degree TEXT,
    goals TEXT
);

CREATE TABLE programs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID REFERENCES organisation (id),
    program_level_id SMALLINT REFERENCES program_levels (id),
    has_government_support BOOLEAN NOT NULL DEFAULT false,
    specialization TEXT,
    direction TEXT,
    profile TEXT,
    faculty TEXT,
    direction_code TEXT,
    qualification_diploma TEXT,
    qualification_project_id UUID REFERENCES qualification_project (id) ON DELETE SET NULL,
    product_presentation TEXT,
    curriculum TEXT,
    program_info_id UUID REFERENCES program_info (id) ON DELETE SET NULL,
    notes TEXT
);

CREATE INDEX programs_organization_id_idx ON programs (organization_id);
CREATE INDEX programs_program_level_id_idx ON programs (program_level_id);
CREATE INDEX programs_qualification_project_id_idx ON programs (qualification_project_id);

CREATE TABLE program_offers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    program_id UUID NOT NULL REFERENCES programs (id) ON DELETE CASCADE,
    study_format_id SMALLINT NOT NULL REFERENCES study_formats (id),
    admission_base_id SMALLINT REFERENCES admission_bases (id),
    duration TEXT,
    notes TEXT,
    UNIQUE NULLS NOT DISTINCT (program_id, study_format_id, admission_base_id)
);

CREATE INDEX program_offers_study_format_id_idx ON program_offers (study_format_id);
CREATE INDEX program_offers_admission_base_id_idx ON program_offers (admission_base_id);

CREATE TABLE offer_prices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    offer_id UUID NOT NULL REFERENCES program_offers (id) ON DELETE CASCADE,
    period TEXT NOT NULL CHECK (period IN ('first_year', 'next_years')),
    kind TEXT NOT NULL CHECK (kind IN ('standard', 'job_guarantee')),
    amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
    UNIQUE (offer_id, period, kind)
);
