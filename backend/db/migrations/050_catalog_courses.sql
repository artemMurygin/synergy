-- Каталог курсов: описание курса, курсы, тарифы/варианты курса и цены.
-- Связи: организации (049), виды курсов и формы обучения (048). Колонки — design.md D5 change programs-catalog-core.
-- Откат: DROP TABLE course_prices; DROP TABLE course_offers; DROP TABLE courses; DROP TABLE course_info;
CREATE TABLE course_info (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    about TEXT,
    advantages TEXT,
    study_process TEXT,
    disciplines TEXT,
    audience TEXT,
    practice TEXT,
    teachers TEXT,
    goals TEXT,
    alumni TEXT,
    admission_documents TEXT,
    faq TEXT
);

CREATE TABLE courses (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id UUID REFERENCES organisation (id),
    course_kind_id SMALLINT REFERENCES course_kinds (id),
    name TEXT NOT NULL CHECK (btrim(name) <> ''),
    direction TEXT,
    document TEXT,
    curriculum TEXT,
    product_presentation TEXT,
    course_info_id UUID REFERENCES course_info (id) ON DELETE SET NULL,
    notes TEXT
);

CREATE INDEX courses_organization_id_idx ON courses (organization_id);
CREATE INDEX courses_course_kind_id_idx ON courses (course_kind_id);
CREATE INDEX courses_course_info_id_idx ON courses (course_info_id);

CREATE TABLE course_offers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_id UUID NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
    tariff TEXT NOT NULL CHECK (tariff IN ('default', 'basic', 'optima', 'premium')),
    study_format_id SMALLINT REFERENCES study_formats (id),
    duration TEXT,
    hours INTEGER CHECK (hours > 0),
    notes TEXT,
    UNIQUE NULLS NOT DISTINCT (course_id, tariff, study_format_id)
);

CREATE INDEX course_offers_study_format_id_idx ON course_offers (study_format_id);

CREATE TABLE course_prices (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    course_offer_id UUID NOT NULL REFERENCES course_offers (id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('full', 'installment', 'lump_sum')),
    amount NUMERIC(12, 2) NOT NULL CHECK (amount >= 0),
    UNIQUE (course_offer_id, kind)
);
