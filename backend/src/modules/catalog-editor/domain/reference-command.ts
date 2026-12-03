/**
 * Правка организации, проекта или значения справочника (D15).
 * `create` версии не несёт; `update` и `delete` - версия из последнего ответа.
 */
export type ReferenceCommand<Fields> =
    | { readonly type: 'create'; readonly fields: Fields }
    | {
          readonly type: 'update';
          readonly id: string;
          readonly expectedVersion: number;
          /** Только изменяемые поля: прочие остаются как есть. */
          readonly fields: Partial<Fields>;
      }
    | { readonly type: 'delete'; readonly id: string; readonly expectedVersion: number };
