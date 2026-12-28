import { SetMetadata } from '@nestjs/common';

export const PUBLIC_ROUTE = 'meetivox:public';
export const Public = () => SetMetadata(PUBLIC_ROUTE, true);
