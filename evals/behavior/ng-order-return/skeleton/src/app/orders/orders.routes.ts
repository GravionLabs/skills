import { Routes } from '@angular/router';
import { OrderPage } from './order-page';

export const ordersRoutes: Routes = [{ path: ':id', component: OrderPage }];
