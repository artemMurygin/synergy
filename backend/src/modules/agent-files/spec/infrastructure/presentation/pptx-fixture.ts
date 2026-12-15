import type JSZip from 'jszip';
import { PresentationTheme } from '../../../domain/presentation/presentation-theme';
import type {
    PlacedElement,
    PresentationPlan,
} from '../../../domain/presentation/presentation-plan';
import { Presentation } from '../../../infrastructure/presentation/presentation';

const theme = PresentationTheme.of({
    fontFace: 'Arial',
    text: '222222',
    background: 'FFFFFF',
    accent: 'C0392B',
    palette: ['1F77B4', 'FF7F0E', '2CA02C'],
    fontSizes: {
        heading: { minPt: 24, maxPt: 40 },
        body: { minPt: 14, maxPt: 24 },
        table: { minPt: 10, maxPt: 18 },
        metricValue: { minPt: 28, maxPt: 60 },
        caption: { minPt: 10, maxPt: 14 },
    },
});

const box = { x: 0.5, y: 0.5, w: 6, h: 2 };
export const placed = (element: PlacedElement['element'], fontSizePt = 18): PlacedElement => ({
    element,
    box,
    fontSizePt,
});

/** Собирает pptx адаптером `Presentation.create`: слайд — список элементов и необязательные заметки. */
export async function buildFixture(
    slides: { elements: PlacedElement[]; notes?: string }[],
): Promise<Buffer> {
    const plan: PresentationPlan = {
        slides: slides.map((s) => ({
            elements: s.elements,
            ...(s.notes === undefined ? {} : { notes: s.notes }),
        })),
    };
    return new Presentation().create({ plan, theme, images: new Map() });
}

/** Текст части архива; нет части — ошибка теста. */
export async function partText(zip: JSZip, path: string): Promise<string> {
    const file = zip.file(path);
    if (file === null) throw new Error(`в архиве нет части ${path}`);
    return file.async('string');
}
