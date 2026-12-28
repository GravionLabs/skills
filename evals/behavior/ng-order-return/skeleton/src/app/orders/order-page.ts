import { CurrencyPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, input, OnInit, signal } from '@angular/core';
import { Order } from './order';

@Component({
  selector: 'app-order-page',
  imports: [CurrencyPipe],
  templateUrl: './order-page.html',
})
export class OrderPage implements OnInit {
  private readonly http = inject(HttpClient);

  readonly id = input.required<string>();
  readonly order = signal<Order | undefined>(undefined);

  ngOnInit(): void {
    this.http.get<Order>(`/api/orders/${this.id()}`).subscribe((order) => this.order.set(order));
  }
}
