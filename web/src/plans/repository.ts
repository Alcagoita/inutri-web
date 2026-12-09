import type { SupabaseClient } from '@supabase/supabase-js'
import { PatientsError } from '../patients/repository'
import { draftToSave, readGrams, type Plan, type PlanFood, type PlanVersion, type Sheet, type SheetMeal } from './model'

/** What the plan sheet (INU-10) reads and writes. The access rules allow it only for the professional's own patients. */
export interface PlanRepository {
  /** The patient's plans and all their versions. */
  list(patientId: string): Promise<{ plans: Plan[]; versions: PlanVersion[] }>
  /** The meals and foods of one version, and its note. */
  content(versionId: string): Promise<{ note: string; meals: SheetMeal[] }>
  /** Foods of the base, for the sheet's picker. */
  foods(): Promise<PlanFood[]>
  /**
   * Saves the sheet as a draft (a new version when the newest one is published) and, with `publish`, publishes it.
   * `endOther` ends another plan the day before this one starts, so they never overlap. Returns the plan id.
   */
  save(input: {
    patientId: string
    planId: string | null
    versions: PlanVersion[]
    sheet: Sheet
    publish: boolean
    endOther: { planId: string; end_date: string } | null
  }): Promise<string>
}

type DbError = { code?: string; message: string }

function fail(error: DbError, doing: string): never {
  console.error(doing, error.code)
  if (error.code === '42501' || error.code === 'PGRST301')
    throw new PatientsError('A sessão terminou ou não tem acesso. Entre de novo.')
  if (error.code === '23P01') throw new PatientsError('As datas coincidem com outro plano desta paciente.')
  throw new PatientsError(`Não foi possível ${doing}. Tente outra vez.`)
}

function check<T>(answer: { data: T | null; error: DbError | null }, doing: string): T {
  if (answer.error) fail(answer.error, doing)
  return answer.data as T
}

const FOOD_COLUMNS = 'id, name, source, kcal, protein_g, carbs_g, fat_g, fibre_g, sugars_g, saturated_fat_g, calcium_mg'
const PAGE = 1000 // Supabase returns at most 1000 rows per request.

type FoodRow = Pick<PlanFood, 'id' | 'name' | 'source'> &
  Record<'kcal' | 'protein_g' | 'carbs_g' | 'fat_g' | 'fibre_g', number | string> &
  Record<'sugars_g' | 'saturated_fat_g' | 'calcium_mg', number | string | null>

const maybe = (v: number | string | null) => (v === null ? null : Number(v))

/** Supabase may send numeric columns as text. */
function toFood(row: FoodRow): PlanFood {
  return {
    ...row,
    kcal: Number(row.kcal),
    protein_g: Number(row.protein_g),
    carbs_g: Number(row.carbs_g),
    fat_g: Number(row.fat_g),
    fibre_g: Number(row.fibre_g),
    sugars_g: maybe(row.sugars_g),
    saturated_fat_g: maybe(row.saturated_fat_g),
    calcium_mg: maybe(row.calcium_mg),
  }
}

let keys = 0
const newKey = () => `k${++keys}`

export function supabasePlanRepository(db: SupabaseClient): PlanRepository {
  return {
    async list(patientId) {
      const doing = 'carregar os planos'
      const plans = check(
        await db.from('plans').select('id, start_date, end_date, medication_weekday').eq('patient_id', patientId),
        doing,
      ) as Plan[]
      if (plans.length === 0) return { plans, versions: [] }
      const versions = check(
        await db
          .from('plan_versions')
          .select('id, plan_id, version, status, note_to_patient, published_at')
          .in(
            'plan_id',
            plans.map((p) => p.id),
          ),
        doing,
      ) as PlanVersion[]
      return { plans, versions }
    },

    async content(versionId) {
      const doing = 'carregar o plano'
      const version = check(
        await db.from('plan_versions').select('note_to_patient').eq('id', versionId).single(),
        doing,
      ) as { note_to_patient: string | null }
      const meals = check(
        await db
          .from('plan_meals')
          .select(`id, name, position, time, patient_text, show_nutrition, plan_items(id, grams, foods(${FOOD_COLUMNS}))`)
          .eq('plan_version_id', versionId)
          .order('position'),
        doing,
      ) as unknown as {
        id: string
        name: string
        time: string | null
        patient_text: string | null
        show_nutrition: boolean | null
        plan_items: { id: string; grams: number | string; foods: FoodRow }[]
      }[]
      return {
        note: version.note_to_patient ?? '',
        meals: meals.map((m) => ({
          key: newKey(),
          name: m.name,
          // PostgreSQL sends "08:00:00"; the sheet keeps "08:00".
          time: m.time ? m.time.slice(0, 5) : '',
          patient_text: m.patient_text,
          show_nutrition: m.show_nutrition ?? true,
          items: m.plan_items.map((i) => ({
            key: newKey(),
            food: toFood(i.foods),
            grams: String(Number(i.grams)).replace('.', ','),
          })),
        })),
      }
    },

    async foods() {
      const out: PlanFood[] = []
      for (let from = 0; ; from += PAGE) {
        const rows = check(
          await db.from('foods').select(FOOD_COLUMNS).order('name').range(from, from + PAGE - 1),
          'carregar os alimentos',
        ) as FoodRow[]
        out.push(...rows.map(toFood))
        if (rows.length < PAGE) return out
      }
    },

    async save({ patientId, planId, versions, sheet, publish, endOther }) {
      const doing = publish ? 'publicar o plano' : 'guardar o rascunho'
      // 1. End the other plan first, so the dates never overlap.
      if (endOther) check(await db.from('plans').update({ end_date: endOther.end_date }).eq('id', endOther.planId), doing)

      // 2. The plan's dates and medication day.
      const dates = { start_date: sheet.start_date, end_date: sheet.end_date, medication_weekday: sheet.medication_weekday }
      let id = planId
      if (id) check(await db.from('plans').update(dates).eq('id', id), doing)
      else {
        const row = check(await db.from('plans').insert({ ...dates, patient_id: patientId }).select('id').single(), doing)
        id = (row as unknown as { id: string }).id
      }

      // 3. The draft: edited in place, or a new version when the newest one is published.
      const note = sheet.note.trim() || null
      const target = planId ? draftToSave(versions) : { version: 1 }
      let versionId: string
      if ('id' in target) {
        versionId = target.id
        check(await db.from('plan_versions').update({ note_to_patient: note }).eq('id', versionId), doing)
        check(await db.from('plan_meals').delete().eq('plan_version_id', versionId), doing)
      } else {
        const row = check(
          await db
            .from('plan_versions')
            .insert({ plan_id: id, version: target.version, note_to_patient: note })
            .select('id')
            .single(),
          doing,
        )
        versionId = (row as unknown as { id: string }).id
      }

      // 4. Meals, then their foods.
      if (sheet.meals.length) {
        const meals = check(
          await db
            .from('plan_meals')
            .insert(
              sheet.meals.map((m, position) => ({
                plan_version_id: versionId,
                name: m.name.trim(),
                position,
                time: m.time || null,
                patient_text: m.patient_text ?? null,
                show_nutrition: m.show_nutrition ?? true,
              })),
            )
            .select('id, position'),
          doing,
        ) as { id: string; position: number }[]
        const byPosition = new Map(meals.map((m) => [m.position, m.id]))
        const items = sheet.meals.flatMap((m, position) =>
          m.items.map((i) => ({ plan_meal_id: byPosition.get(position)!, food_id: i.food.id, grams: readGrams(i.grams) })),
        )
        if (items.length) check(await db.from('plan_items').insert(items), doing)
      }

      // 5. Publishing marks this version as the one the app shows.
      if (publish)
        check(
          await db.from('plan_versions').update({ status: 'published', published_at: new Date().toISOString() }).eq('id', versionId),
          doing,
        )
      return id!
    },
  }
}
