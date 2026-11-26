import { ArrayMaxSize, ArrayUnique, IsArray, IsUUID } from 'class-validator';

export class UpdateGoalSharingDto {
  /** Lista vazia = deixa de compartilhar. Maximo de 3 pessoas do proprio grupo, sem repetir. */
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(3)
  @IsUUID('all', { each: true })
  memberUserIds!: string[];
}
