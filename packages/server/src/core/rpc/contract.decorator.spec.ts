import { expectTypeOf, test } from 'vite-plus/test';

import type { MaterialCountInput } from '../../materials/dto/get-material.dto.ts';
import type { CreateProjectInput } from '../../projects/dto/project-inputs.dto.ts';
import { Contract } from './contract.decorator.ts';
import type { ContractImplementation, ContractInput } from './contract.decorator.ts';

test('requires a controller to accept the registered contract DTO', () => {
  const decorate = Contract('projects');

  type Projects = ContractImplementation<'projects'>;

  type Target = Parameters<typeof decorate>[0];

  type Narrowed = Omit<Projects, 'create'> & {
    create(input: CreateProjectInput & { color: string }): ReturnType<Projects['create']>;
  };

  expectTypeOf<ContractInput<'projects', 'create'>>().toEqualTypeOf<CreateProjectInput>();
  expectTypeOf<ContractInput<'materials', 'count'>>().toEqualTypeOf<MaterialCountInput>();
  expectTypeOf<abstract new () => Projects>().toExtend<Target>();
  expectTypeOf<abstract new () => Narrowed>().not.toExtend<Target>();
});
